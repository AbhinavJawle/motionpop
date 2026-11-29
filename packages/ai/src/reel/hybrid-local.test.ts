import {
  ReelPlanSchema,
  ReelSceneSchema,
  type ReelScene,
  type ReelWord,
} from '@motionpop/schemas';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chromeOnDeviceProvider } from '../providers/gemini-byok';
import type { Router, RunResult, TaskDef } from '../router';
import { directReel } from './director';
import { draftToReelPlan, reelDraftLocalTask, type ReelDraftOutput } from './draft-local';
import { reelNoteContext } from './note';
import {
  applyReelNoteLocal,
  extractCustomHtmlTexts,
  extractSceneTexts,
  hideElementInHtml,
  reelNoteLocalInput,
  reelNoteLocalPromptV1,
  reelNoteLocalTask,
  replaceTextInHtml,
  tryCompoundReelNote,
  tryDeterministicReelNote,
  type ReelNoteLocalOutput,
} from './note-local';
import { pipQuickTask, pipQuickToModelOutput, type PipQuickOutput } from '../tasks/pip-quick';

const WORDS: ReelWord[] =
  'Our retention jumped ninety two percent this year with automated motion graphics. Try Motionpop now.'
    .split(' ')
    .map((text, i) => ({ text, startMs: i * 400, endMs: i * 400 + 360 }));
const DURATION_MS = WORDS.at(-1)!.endMs + 400;

function stubRouter(answer: (id: string, input: unknown) => unknown): Router {
  return {
    async run<I, O>(task: TaskDef<I, O>, input: I): Promise<RunResult<O>> {
      const output = task.output.parse(answer(task.id, input));
      return {
        output,
        ranOn: 'device',
        model: 'gemini-nano',
        costCredits: 0,
        latencyMs: 12,
        attempts: 1,
        cached: false,
      };
    },
  };
}

const SAMPLE_SCENES: ReelScene[] = [
  {
    id: 's-counter',
    startMs: 0,
    endMs: 3000,
    layout: 'split',
    bg: 'light',
    tag: 'STATS',
    content: {
      template: 'counter',
      value: 40,
      decimals: 0,
      prefix: '',
      suffix: '%',
      label: 'Old label',
    },
  },
  {
    id: 's-headline',
    startMs: 0,
    endMs: 3000,
    layout: 'split',
    bg: 'light',
    content: { template: 'headline', kicker: 'INTRO', title: 'Hello world' },
  },
  {
    id: 's-punch',
    startMs: 0,
    endMs: 3000,
    layout: 'speaker',
    content: { template: 'punch', top: 'KEY', text: 'Big point' },
  },
  {
    id: 's-cta',
    startMs: 0,
    endMs: 3000,
    layout: 'speaker',
    content: { template: 'cta', verb: 'Try', keyword: 'NOW' },
  },
  {
    id: 's-custom',
    startMs: 0,
    endMs: 3000,
    layout: 'split',
    bg: 'dark',
    content: {
      template: 'custom',
      title: 'Rocket chart',
      brief: 'rocket chart',
      html: '<div>40%</div>',
      css: '.a{}',
      script: 'return 1;',
    },
  },
];

describe('hybrid on-device reel & pip tasks (Gemini Nano)', () => {
  it('all three local tasks are strictly ONLY_ON_DEVICE with 0 cloud cost and no silent fallback', () => {
    for (const task of [reelNoteLocalTask(), pipQuickTask(), reelDraftLocalTask()]) {
      expect(task.mode({} as never, {} as never)).toBe('ONLY_ON_DEVICE');
      expect(task.cloudCost({} as never)).toBe(0);
      expect(task.cloudFallback).toBe(false);
    }
  });

  it('reel.note.local applies counter value (with prefix/suffix), bg, layout, tag, hook, replace, and caption fixes', () => {
    const counter = SAMPLE_SCENES[0]!;
    const ctx = reelNoteContext(counter, WORDS, 'mono');
    const inp = reelNoteLocalInput(ctx, { noteText: 'change 40 to $92.5M and make it dark' });
    expect(inp.sceneValue).toBe(40);

    const applied = applyReelNoteLocal(ctx, {
      action: 'edit',
      message: 'Updated to $92.5M on dark',
      field: 'value',
      to: '$92.5M',
      bg: 'dark',
    });
    expect(applied.changed).toBe(true);
    expect(applied.escalate).toBe(false);
    expect(applied.scene.bg).toBe('dark');
    expect(applied.scene.content).toMatchObject({
      template: 'counter',
      value: 92.5,
      decimals: 1,
      prefix: '$',
      suffix: 'M',
    });

    // Caption word fix validates against spoken words.
    const cap = applyReelNoteLocal(ctx, {
      action: 'edit',
      message: 'Fixed caption',
      field: 'caption',
      from: 'retention',
      to: 'Revenue',
    });
    expect(cap.changed).toBe(true);
    expect(cap.captions).toEqual([{ find: 'retention', replace: 'Revenue' }]);

    // Hook update on scene 1.
    const hookEdit = applyReelNoteLocal(
      ctx,
      { action: 'edit', message: 'Updated hook', field: 'hook', to: 'New Hook' },
      { hook: 'Old Hook' },
    );
    expect(hookEdit.changed).toBe(true);
    expect(hookEdit.hook).toBe('New Hook');
  });

  it('reel.note.local supports surgical text/stat/multi-field edits and sub-element hiding on custom scenes while escalating structural code ops', () => {
    const richCustom: ReelScene = {
      id: 's-custom-rich',
      startMs: 0,
      endMs: 3000,
      layout: 'split',
      bg: 'dark',
      content: {
        template: 'custom',
        title: 'Inside the White House',
        brief: 'editorial house callout',
        html: '<div class="scene"><h1>Inside the <em>White</em> House</h1><div class="stat">40%</div><div class="badge"><span class="dot"></span><span>SOUTH PORTICO</span></div></div>',
        css: '.scene{}',
        script: 'return 1;',
      },
    };
    const customCtx = reelNoteContext(richCustom, WORDS, 'mono');

    // Extracts readable visible texts directly from custom HTML (including inline tags).
    const texts = extractSceneTexts(richCustom.content);
    expect(texts).toContain('Inside the White House');
    expect(texts).toContain('40%');
    expect(texts).toContain('SOUTH PORTICO');

    // Multi-field edit (headline + stat + light background) in ONE on-device call.
    const multi = applyReelNoteLocal(customCtx, {
      action: 'edit',
      message: 'Updated headline, stat, and light bg',
      field: 'replace',
      from: 'Inside the White House || 40%',
      to: 'SHIP IN 60 SECONDS || 300ms',
      bg: 'light',
    });
    expect(multi.changed).toBe(true);
    expect(multi.escalate).toBe(false);
    expect(multi.scene.bg).toBe('light');
    expect(multi.scene.content.template).toBe('custom');
    if (multi.scene.content.template === 'custom') {
      expect(multi.scene.content.html).toContain('SHIP IN 60 SECONDS');
      expect(multi.scene.content.html).toContain('300ms');
      expect(multi.scene.content.html).toContain('SOUTH PORTICO');
      expect(multi.scene.content.title).toBe('SHIP IN 60 SECONDS');
    }

    // Generic `from: "headline || stat"` also resolves cleanly on custom scenes.
    const genericMulti = applyReelNoteLocal(customCtx, {
      action: 'edit',
      message: 'Updated headline and stat',
      field: 'replace',
      from: 'headline || stat',
      to: 'BUILT IN CHROME || 0ms',
      bg: 'light',
    });
    expect(genericMulti.changed).toBe(true);
    if (genericMulti.scene.content.template === 'custom') {
      expect(genericMulti.scene.content.html).toContain('BUILT IN CHROME');
      expect(genericMulti.scene.content.html).toContain('0ms');
    }

    // HTML-escapes replacement text so XSS tags can never be injected into custom HTML.
    const xss = replaceTextInHtml('<h1>Hello</h1>', 'Hello', '<script>alert(1)</script>');
    expect(xss.hit).toBe(true);
    expect(xss.next).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(xss.next).not.toContain('<script>');

    // Surgical removal hides ONLY the circled badge wrapper (not the whole graphic!) and keeps DOM node intact.
    const hidBadge = applyReelNoteLocal(customCtx, {
      action: 'edit',
      message: 'Removed SOUTH PORTICO',
      field: 'remove',
      from: 'SOUTH PORTICO',
    });
    expect(hidBadge.changed).toBe(true);
    expect(hidBadge.scene.content.template).toBe('custom');
    if (hidBadge.scene.content.template === 'custom') {
      expect(hidBadge.scene.content.html).toMatch(
        /<div class="badge" style="display:none !important;visibility:hidden !important;">/,
      );
      expect(hidBadge.scene.content.html).toContain('Inside the <em>White</em> House');
      // Hidden element is omitted from future visible text extraction.
      expect(extractCustomHtmlTexts(hidBadge.scene.content.html)).not.toContain('SOUTH PORTICO');
    }

    // Deterministic "remove this" with circledTexts hides ONLY the circled sub-element (never wipes the whole scene).
    const detSurgical = tryDeterministicReelNote(customCtx, 'remove this', {
      parts: ['graphic'],
      circledTexts: ['SOUTH PORTICO'],
    });
    expect(detSurgical?.changed).toBe(true);
    expect(detSurgical?.scene.content.template).toBe('custom');
    if (detSurgical?.scene.content.template === 'custom') {
      expect(detSurgical.scene.content.html).toContain('display:none !important');
      expect(detSurgical.scene.content.html).toContain('Inside the <em>White</em> House');
    }

    // Explicit "remove the graphic" still clears the entire custom scene.
    const detWhole = tryDeterministicReelNote(customCtx, 'remove the graphic', {
      parts: ['graphic'],
      circledTexts: ['SOUTH PORTICO'],
    });
    expect(detWhole?.changed).toBe(true);
    expect(detWhole?.scene.content).toEqual({ template: 'none' });

    // Nonexistent explicit remove target escalates cleanly instead of nuking the graphic.
    const badRemove = applyReelNoteLocal(customCtx, {
      action: 'edit',
      message: 'Remove nonexistent badge',
      field: 'remove',
      from: 'NOT IN SCENE',
    });
    expect(badRemove.changed).toBe(false);
    expect(badRemove.escalate).toBe(true);
    expect(badRemove.scene.content.template).toBe('custom');

    // Structural custom code edits (add_item, icon, style) still cleanly escalate.
    const blocked = applyReelNoteLocal(customCtx, {
      action: 'edit',
      message: 'Add new custom card',
      field: 'add_item',
      to: 'New row',
    });
    expect(blocked.changed).toBe(false);
    expect(blocked.escalate).toBe(true);

    // Background switch still works cleanly on custom scenes.
    const allowedBg = applyReelNoteLocal(customCtx, {
      action: 'edit',
      message: 'Light background',
      bg: 'light',
    });
    expect(allowedBg.changed).toBe(true);
    expect(allowedBg.scene.bg).toBe('light');

    // Multi-field edit (`headline || stat` + `bg`) also works on built-in `counter` scenes.
    const counterCtx = reelNoteContext(SAMPLE_SCENES[0]!, WORDS, 'mono');
    expect(extractSceneTexts(SAMPLE_SCENES[0]!.content)).toContain('40%');
    const counterMulti = applyReelNoteLocal(counterCtx, {
      action: 'edit',
      message: 'Updated headline, stat, and bg',
      field: 'replace',
      from: 'Old label || 40%',
      to: 'SHIP IN 60 SECONDS || 300ms',
      bg: 'dark',
    });
    expect(counterMulti.changed).toBe(true);
    expect(counterMulti.scene.bg).toBe('dark');
    expect(counterMulti.scene.content).toMatchObject({
      template: 'counter',
      label: 'SHIP IN 60 SECONDS',
      value: 300,
      decimals: 0,
      prefix: '',
      suffix: 'ms',
    });

    // Surgical removal on built-in `headline` kicker and `list` bullet keeps the rest of the graphic intact.
    const headlineCtx = reelNoteContext(SAMPLE_SCENES[1]!, WORDS, 'mono');
    const rmKicker = tryDeterministicReelNote(headlineCtx, 'remove this', {
      parts: ['graphic'],
      circledTexts: ['INTRO'],
    });
    expect(rmKicker?.changed).toBe(true);
    expect(rmKicker?.scene.content).toEqual({ template: 'headline', title: 'Hello world' });

    // `hideElementInHtml` leaves outer wrappers intact when target is a leaf element.
    const leafHide = hideElementInHtml(
      '<section><h1>Main</h1><p>Keep me</p><span>Drop me</span></section>',
      'Drop me',
    );
    expect(leafHide.hit).toBe(true);
    expect(leafHide.next).toContain('<h1>Main</h1>');
    expect(leafHide.next).toContain('<p>Keep me</p>');
    expect(leafHide.next).toContain('<span style="display:none !important;visibility:hidden !important;">Drop me</span>');
  });

  it('reel.note.local never breaks speaker-only templates with non-speaker layouts', () => {
    const punchCtx = reelNoteContext(SAMPLE_SCENES[2]!, WORDS, 'mono');
    const res = applyReelNoteLocal(punchCtx, {
      action: 'edit',
      message: 'Tried split',
      layout: 'split',
    });
    expect(res.changed).toBe(false);
    expect(res.escalate).toBe(true);
    expect(res.scene.layout).toBe('speaker');
  });

  it('reel.note.local removes graphics (including custom), tags, kickers, and hooks cleanly', () => {
    const counterCtx = reelNoteContext(SAMPLE_SCENES[0]!, WORDS, 'mono');
    const removed = applyReelNoteLocal(counterCtx, {
      action: 'edit',
      field: 'remove',
      to: 'graphic',
      message: 'Removed the graphic',
    });
    expect(removed.changed).toBe(true);
    expect(removed.escalate).toBe(false);
    expect(removed.scene.layout).toBe('speaker');
    expect(removed.scene.content).toEqual({ template: 'none' });
    expect(removed.scene.tag).toBeUndefined();

    // Switching layout to speaker also removes the graphic cleanly.
    const speaker = applyReelNoteLocal(counterCtx, {
      action: 'edit',
      layout: 'speaker',
      message: 'Just speaker',
    });
    expect(speaker.changed).toBe(true);
    expect(speaker.scene.layout).toBe('speaker');
    expect(speaker.scene.content).toEqual({ template: 'none' });

    // Removing a custom graphic works too.
    const customCtx = reelNoteContext(SAMPLE_SCENES[4]!, WORDS, 'mono');
    const removedCustom = applyReelNoteLocal(customCtx, {
      action: 'edit',
      field: 'remove',
      message: 'Removed custom graphic',
    });
    expect(removedCustom.changed).toBe(true);
    expect(removedCustom.scene.content).toEqual({ template: 'none' });

    // Removing corner tag via to="" or field="remove", to="tag".
    const removedTag = applyReelNoteLocal(counterCtx, {
      action: 'edit',
      field: 'tag',
      to: '',
      message: 'Removed tag',
    });
    expect(removedTag.changed).toBe(true);
    expect(removedTag.scene.tag).toBeUndefined();

    // Removing hook via to="" returns hook: null.
    const removedHook = applyReelNoteLocal(
      counterCtx,
      { action: 'edit', field: 'hook', to: '', message: 'Removed hook' },
      { hook: 'Six tools' },
    );
    expect(removedHook.changed).toBe(true);
    expect(removedHook.hook).toBeNull();

    // Deterministic safety net catches "remove this" even when Nano escalates.
    const det = tryDeterministicReelNote(counterCtx, 'remove this');
    expect(det?.changed).toBe(true);
    expect(det?.scene.layout).toBe('speaker');
    expect(det?.scene.content).toEqual({ template: 'none' });

    // Circled tag + "remove this" removes just the tag.
    const detTag = tryDeterministicReelNote(counterCtx, 'remove this', { parts: ['tag'] });
    expect(detTag?.changed).toBe(true);
    expect(detTag?.scene.tag).toBeUndefined();
    expect(detTag?.scene.content.template).toBe('counter');

    // Complex prompts do NOT trigger deterministic fallback.
    expect(tryDeterministicReelNote(counterCtx, 'draw a 3D rocket chart')).toBeNull();
  });

  it('reel.note.local supports wide on-device capabilities: add/remove items, icons, style toggles, logo title, clip zoom, and text/data swaps', () => {
    const listScene: ReelScene = {
      id: 's-list',
      startMs: 0,
      endMs: 4000,
      layout: 'split',
      bg: 'light',
      content: {
        template: 'list',
        title: 'Why local',
        items: [
          { at: 200, icon: 'check', text: 'Instant' },
          { at: 900, icon: 'check', text: 'Private' },
        ],
      },
    };
    const listCtx = reelNoteContext(listScene, WORDS, 'mono');

    // Add item + remove item (and respect min=2 guard).
    const added = applyReelNoteLocal(listCtx, {
      action: 'edit',
      field: 'add_item',
      to: 'Works offline',
      message: 'Added bullet',
    });
    expect(added.changed).toBe(true);
    expect(added.scene.content.template === 'list' && added.scene.content.items.length).toBe(3);

    const addedCtx = reelNoteContext(added.scene, WORDS, 'mono');
    const removedItem = applyReelNoteLocal(addedCtx, {
      action: 'edit',
      field: 'remove_item',
      from: 'private',
      message: 'Removed Private',
    });
    expect(removedItem.changed).toBe(true);
    expect(
      removedItem.scene.content.template === 'list' &&
        removedItem.scene.content.items.map((x) => x.text),
    ).toEqual(['Instant', 'Works offline']);

    // Cannot drop a 2-item list below schema minimum (2) -> cleanly escalates.
    const minGuard = applyReelNoteLocal(listCtx, {
      action: 'edit',
      field: 'remove_item',
      from: 'last',
      message: 'Tried removing below min',
    });
    expect(minGuard.changed).toBe(false);
    expect(minGuard.escalate).toBe(true);

    // Icon alias ("fire" -> "flame").
    const iconed = applyReelNoteLocal(listCtx, {
      action: 'edit',
      field: 'icon',
      to: 'fire',
      message: 'Changed icon',
    });
    expect(iconed.changed).toBe(true);
    expect(iconed.scene.content.template === 'list' && iconed.scene.content.items[0]!.icon).toBe(
      'flame',
    );

    // Chart bars/line toggle + point value update.
    const chartScene: ReelScene = {
      id: 's-chart',
      startMs: 0,
      endMs: 4000,
      layout: 'split',
      bg: 'light',
      content: {
        template: 'chart',
        kind: 'line',
        title: 'Growth',
        unit: '%',
        points: [
          { label: 'Q1', value: 20 },
          { label: 'Q2', value: 50 },
        ],
      },
    };
    const chartCtx = reelNoteContext(chartScene, WORDS, 'mono');
    const bars = applyReelNoteLocal(chartCtx, {
      action: 'edit',
      field: 'style',
      to: 'bars',
      message: 'Bar chart',
    });
    expect(bars.changed).toBe(true);
    expect(bars.scene.content.template === 'chart' && bars.scene.content.kind).toBe('bars');

    const ptEdit = applyReelNoteLocal(chartCtx, {
      action: 'edit',
      field: 'value',
      from: 'Q2',
      to: '85',
      message: 'Updated Q2',
    });
    expect(ptEdit.changed).toBe(true);
    expect(ptEdit.scene.content.template === 'chart' && ptEdit.scene.content.points[1]!.value).toBe(
      85,
    );

    // Compare swap sides + winner toggle.
    const cmpScene: ReelScene = {
      id: 's-cmp',
      startMs: 0,
      endMs: 4000,
      layout: 'split',
      bg: 'light',
      content: { template: 'compare', left: 'Old', right: 'New', winner: 'right', rows: [] },
    };
    const swappedSides = applyReelNoteLocal(reelNoteContext(cmpScene, WORDS, 'mono'), {
      action: 'edit',
      field: 'style',
      to: 'swap',
      message: 'Swapped sides',
    });
    expect(swappedSides.changed).toBe(true);
    expect(swappedSides.scene.content).toMatchObject({ left: 'New', right: 'Old', winner: 'left' });

    // Logo name edit via field="title".
    const logoScene: ReelScene = {
      id: 's-logo',
      startMs: 0,
      endMs: 4000,
      layout: 'split',
      bg: 'light',
      content: {
        template: 'logo',
        media: { kind: 'logo', query: 'Acme' },
        name: 'Acme',
      },
    };
    const logoEdited = applyReelNoteLocal(reelNoteContext(logoScene, WORDS, 'mono'), {
      action: 'edit',
      field: 'title',
      to: 'Motionpop',
      message: 'Renamed logo',
    });
    expect(logoEdited.changed).toBe(true);
    expect(logoEdited.scene.content.template === 'logo' && logoEdited.scene.content.name).toBe(
      'Motionpop',
    );

    // Clip fit, audioMode, and zoom edits.
    const clipScene: ReelScene = {
      id: 's-clip',
      startMs: 0,
      endMs: 4000,
      layout: 'full',
      content: {
        template: 'clip',
        clipId: 'c1',
        clipStartMs: 0,
        fit: 'cover',
        focusX: 0.5,
        focusY: 0.5,
        zoom: 1,
        audioMode: 'mute',
      },
    };
    const clipCtx = reelNoteContext(clipScene, WORDS, 'mono');
    const zoomed = applyReelNoteLocal(clipCtx, {
      action: 'edit',
      field: 'value',
      to: '1.8x',
      message: 'Zoomed in',
    });
    expect(zoomed.changed).toBe(true);
    expect(zoomed.scene.content.template === 'clip' && zoomed.scene.content.zoom).toBe(1.8);

    // Swap counter -> punchline (preserves visible text when `to` omitted) & counter -> list.
    const counterCtx = reelNoteContext(SAMPLE_SCENES[0]!, WORDS, 'mono');
    const toPunch = applyReelNoteLocal(counterCtx, {
      action: 'edit',
      field: 'swap',
      template: 'punch',
      message: 'Switched to punchline',
    });
    expect(toPunch.changed).toBe(true);
    expect(toPunch.scene.layout).toBe('speaker');
    expect(toPunch.scene.content.template).toBe('punch');

    const toList = applyReelNoteLocal(counterCtx, {
      action: 'edit',
      field: 'swap',
      template: 'list',
      to: 'Key wins | Fast; Free; Offline',
      message: 'Switched to list',
    });
    expect(toList.changed).toBe(true);
    expect(toList.scene.content).toMatchObject({
      template: 'list',
      title: 'Key wins',
    });

    // Refuses to invent fake numbers when swapping to chart without numeric points.
    const badChart = applyReelNoteLocal(counterCtx, {
      action: 'edit',
      field: 'swap',
      template: 'chart',
      to: 'Revenue growth',
      message: 'Tried chart with no data',
    });
    expect(badChart.changed).toBe(false);
    expect(badChart.escalate).toBe(true);
  });

  it('pip.quick maps simple commands, normalizes setReelTheme hexes from choice or instruction, and blocks updateSlot on reel scenes', () => {
    const ok = pipQuickToModelOutput({
      escalate: false,
      reply: 'Switching to cream look, warm gradient, and hiding captions.',
      steps: [
        { action: 'setReelLook', label: 'Switch reel to Cream look', choice: 'cream' },
        { action: 'setCaptions', label: 'Turn captions off', choice: 'off' },
        // Even if Nano accidentally puts hex in `choice`, normalizer moves it to `instruction`!
        { action: 'setReelTheme', label: 'Coral accent', choice: '#ff5a36 bold' },
        // `updateSlot` targeting a reel scene (`r1`) must be stripped so it never bills cloud.
        { action: 'updateSlot', label: 'Bad reel target', slot: 'r1', instruction: 'redesign' },
      ],
    });
    expect(ok?.steps).toHaveLength(3);
    expect(ok?.steps[0]).toMatchObject({ action: 'setReelLook', choice: 'cream', slot: 'none' });
    expect(ok?.steps[2]).toMatchObject({
      action: 'setReelTheme',
      choice: 'bold',
      instruction: '#FF5A36',
    });
    // Named theme colours ("purple emerald") resolve to valid hexes automatically.
    const namedTheme = pipQuickToModelOutput({
      escalate: false,
      reply: 'Applied purple and emerald theme.',
      steps: [
        { action: 'setReelTheme', label: 'Purple emerald', choice: 'bold', instruction: 'purple emerald' },
        { action: 'removeSlot', label: 'Remove slot 1', slot: 's1' },
      ],
    });
    expect(namedTheme?.steps).toHaveLength(2);
    expect(namedTheme?.steps[0]).toMatchObject({
      action: 'setReelTheme',
      choice: 'bold',
      instruction: '#9333EA #10B981',
    });
    expect(namedTheme?.steps[1]).toMatchObject({ action: 'removeSlot', slot: 's1' });

    expect(
      pipQuickToModelOutput({ escalate: true, reply: 'Needs cloud', steps: [] }),
    ).toBeNull();
    // All-invalid steps returns null so caller escalates cleanly.
    expect(
      pipQuickToModelOutput({
        escalate: false,
        reply: 'Reset theme',
        steps: [{ action: 'setReelTheme', label: 'No hex', choice: 'reset' }],
      }),
    ).toBeNull();
  });

  it('reel.draft directs a valid tiled ReelPlan on-device when preferOnDevice is set or cloud fails', async () => {
    const draft: ReelDraftOutput = {
      hook: '92% Retention',
      beats: [
        { fromWord: 0, template: 'counter', title: 'Retention lift', value: 92, suffix: '%' },
        { fromWord: 4, template: 'list', title: 'Why it works', items: 'Fast; Free; Local' },
        { fromWord: 8, template: 'compare', title: 'Cloud vs Local', items: 'Zero lag; Private' },
        { fromWord: 12, template: 'cta', title: 'MOTIONPOP', kicker: 'Try' },
      ],
    };
    const plan = draftToReelPlan(draft, WORDS, DURATION_MS, 'cream');
    expect(plan.scenes).toHaveLength(4);
    expect(plan.scenes[0]!.layout).toBe('card');
    expect(plan.scenes[1]!.content.template).toBe('list');
    expect(plan.scenes[2]!.content.template).toBe('compare');
    expect(plan.by).toBe('gemini-nano');

    const router = stubRouter((id) => {
      if (id === 'reel.draft') return draft;
      throw new Error('offline');
    });
    const r = await directReel(router, {
      look: 'mono',
      words: WORDS,
      durationMs: DURATION_MS,
      preferOnDevice: true,
    });
    expect(r.source).toBe('device');
    expect(r.plan.scenes).toHaveLength(4);

    const fallback = await directReel(router, {
      look: 'mono',
      words: WORDS,
      durationMs: DURATION_MS,
      fallbackOnDevice: true,
    });
    expect(fallback.source).toBe('device');
    expect(fallback.error).toBe('offline');
  });

  it('property: draftToReelPlan never throws and always outputs a valid tiled ReelPlan for arbitrary Nano outputs', () => {
    const beatArb = fc.record({
      fromWord: fc.integer({ min: -5, max: 100 }),
      template: fc.constantFrom('headline' as const, 'counter' as const, 'punch' as const, 'cta' as const),
      title: fc.string({ maxLength: 60 }),
      kicker: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
      value: fc.option(fc.double({ noNaN: false, noDefaultInfinity: false }), { nil: undefined }),
      suffix: fc.option(fc.string({ maxLength: 12 }), { nil: undefined }),
    });
    const draftArb = fc.record({
      hook: fc.option(fc.string({ maxLength: 60 }), { nil: undefined }),
      beats: fc.array(beatArb, { minLength: 1, maxLength: 12 }),
    });

    fc.assert(
      fc.property(
        draftArb,
        fc.constantFrom('mono' as const, 'cream' as const),
        fc.integer({ min: 100, max: 60_000 }),
        (draft, look, dur) => {
          const plan = draftToReelPlan(draft as ReelDraftOutput, WORDS, dur, look);
          expect(ReelPlanSchema.safeParse(plan).success).toBe(true);
          expect(plan.scenes.length).toBeGreaterThan(0);
          expect(plan.scenes[0]!.startMs).toBe(0);
          expect(plan.by).toBe('gemini-nano');
        },
      ),
      { numRuns: 100 },
    );
  });

  it('property: applyReelNoteLocal never throws and always produces a schema-valid scene', () => {
    const outArb = fc.record({
      action: fc.constantFrom('edit' as const, 'escalate' as const),
      message: fc.string({ maxLength: 140 }),
      field: fc.option(
        fc.constantFrom(
          'remove' as const,
          'title' as const,
          'kicker' as const,
          'sub' as const,
          'tag' as const,
          'bg' as const,
          'layout' as const,
          'hook' as const,
          'value' as const,
          'replace' as const,
          'caption' as const,
          'add_item' as const,
          'remove_item' as const,
          'icon' as const,
          'style' as const,
          'swap' as const,
        ),
        { nil: undefined },
      ),
      to: fc.option(fc.string({ maxLength: 160 }), { nil: undefined }),
      from: fc.option(fc.string({ maxLength: 80 }), { nil: undefined }),
      bg: fc.option(fc.constantFrom('light' as const, 'cream' as const, 'dark' as const), {
        nil: undefined,
      }),
      layout: fc.option(
        fc.constantFrom('split' as const, 'card' as const, 'pip' as const, 'full' as const, 'speaker' as const),
        { nil: undefined },
      ),
      template: fc.option(
        fc.constantFrom(
          'headline' as const,
          'counter' as const,
          'punch' as const,
          'cta' as const,
          'list' as const,
          'checklist' as const,
          'compare' as const,
          'statement' as const,
          'quote' as const,
          'progress' as const,
          'terminal' as const,
          'chart' as const,
          'flow' as const,
        ),
        { nil: undefined },
      ),
    });

    fc.assert(
      fc.property(fc.constantFrom(...SAMPLE_SCENES), outArb, (scene, out) => {
        const ctx = reelNoteContext(scene, WORDS, 'mono');
        const res = applyReelNoteLocal(ctx, out as ReelNoteLocalOutput, { hook: 'Six tools' });
        expect(ReelSceneSchema.safeParse(res.scene).success).toBe(true);
        if (!res.changed) expect(res.escalate).toBe(true);
      }),
      { numRuns: 150 },
    );
  });

  it('property: pipQuickToModelOutput never throws and never leaks reel-targeted updateSlot steps', () => {
    const stepArb = fc.record({
      action: fc.constantFrom(
        'setReelLook' as const,
        'setCaptions' as const,
        'setReelTheme' as const,
        'setSound' as const,
        'setMusic' as const,
        'setStyle' as const,
        'setFormat' as const,
        'toggleCuts' as const,
        'clearScene' as const,
        'updateSlot' as const,
      ),
      label: fc.string({ maxLength: 90 }),
      choice: fc.option(fc.string({ maxLength: 120 }), { nil: undefined }),
      slot: fc.option(fc.constantFrom('r1', 'r2', 's1', 's2', 'none', ''), { nil: undefined }),
      instruction: fc.option(fc.string({ maxLength: 160 }), { nil: undefined }),
    });
    const quickArb = fc.record({
      escalate: fc.boolean(),
      reply: fc.string({ maxLength: 180 }),
      steps: fc.array(stepArb, { maxLength: 4 }),
    });

    fc.assert(
      fc.property(quickArb, (q) => {
        const res = pipQuickToModelOutput(q as PipQuickOutput);
        if (q.escalate) expect(res).toBeNull();
        if (res) {
          for (const s of res.steps) {
            if (s.action === 'updateSlot') expect(s.slot).toMatch(/^s\d+$/i);
            if (s.action === 'setReelTheme') expect(s.instruction).toMatch(/#[0-9A-F]{6}/);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe('chromeOnDeviceProvider multimodal support', () => {
  const origLM = (globalThis as Record<string, unknown>).LanguageModel;
  afterEach(() => {
    if (origLM === undefined) delete (globalThis as Record<string, unknown>).LanguageModel;
    else (globalThis as Record<string, unknown>).LanguageModel = origLM;
  });

  it('passes expectedInputs with image and multimodal Blob payload when req.media is present', async () => {
    const promptSpy = vi.fn(async () => '{"action":"edit","message":"ok"}');
    const destroySpy = vi.fn();
    const createSpy = vi.fn(async () => ({ prompt: promptSpy, destroy: destroySpy }));
    const availabilitySpy = vi.fn(async () => 'available');
    (globalThis as Record<string, unknown>).LanguageModel = {
      availability: availabilitySpy,
      create: createSpy,
    };

    const provider = chromeOnDeviceProvider();
    const res = await provider.generate({
      mode: 'ONLY_ON_DEVICE',
      model: 'gemini-nano',
      system: 'sys',
      prompt: 'Fix typo',
      jsonSchema: { type: 'object' },
      media: { mimeType: 'image/jpeg', base64: btoa('fake-jpeg-bytes') },
    });

    expect(res.ranOn).toBe('device');
    expect(availabilitySpy).toHaveBeenCalledWith({
      expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }],
    });
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      }),
    );
    const firstArg = (promptSpy.mock.calls[0] as unknown[] | undefined)?.[0] as Array<{
      role: string;
      content: Array<{ type: string; value: unknown }>;
    }>;
    expect(Array.isArray(firstArg)).toBe(true);
    expect(firstArg[0]!.content[1]!.type).toBe('image');
    expect(firstArg[0]!.content[1]!.value).toBeInstanceOf(Blob);
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to text-only Nano when multimodal image input is unavailable', async () => {
    const promptSpy = vi.fn(async () => '{"action":"edit","message":"ok"}');
    const destroySpy = vi.fn();
    const createSpy = vi.fn(async () => ({ prompt: promptSpy, destroy: destroySpy }));
    const availabilitySpy = vi
      .fn()
      .mockResolvedValueOnce('unavailable')
      .mockResolvedValueOnce('available');
    (globalThis as Record<string, unknown>).LanguageModel = {
      availability: availabilitySpy,
      create: createSpy,
    };

    const provider = chromeOnDeviceProvider();
    const res = await provider.generate({
      mode: 'ONLY_ON_DEVICE',
      model: 'gemini-nano',
      system: 'sys',
      prompt: 'Fix typo',
      jsonSchema: { $schema: 'http://json-schema.org/draft-07/schema#', type: 'object' },
      media: { mimeType: 'image/jpeg', base64: btoa('fake-jpeg-bytes') },
    });

    expect(res.ranOn).toBe('device');
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedInputs: [{ type: 'text', languages: ['en'] }],
      }),
    );
    expect(promptSpy).toHaveBeenCalledWith(
      'Fix typo',
      expect.objectContaining({ responseConstraint: { type: 'object' } }),
    );
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('retries text-only when multimodal prompt throws (e.g. QuotaExceededError)', async () => {
    const promptSpy = vi
      .fn()
      .mockRejectedValueOnce(new Error('QuotaExceededError: image too large'))
      .mockResolvedValueOnce('{"action":"edit","field":"remove","message":"Removed"}');
    const destroySpy = vi.fn();
    const createSpy = vi.fn(async () => ({ prompt: promptSpy, destroy: destroySpy }));
    const availabilitySpy = vi.fn(async () => 'available');
    (globalThis as Record<string, unknown>).LanguageModel = {
      availability: availabilitySpy,
      create: createSpy,
    };

    const provider = chromeOnDeviceProvider();
    const res = await provider.generate({
      mode: 'ONLY_ON_DEVICE',
      model: 'gemini-nano',
      system: 'sys',
      prompt: 'remove this',
      jsonSchema: { type: 'object' },
      media: { mimeType: 'image/jpeg', base64: btoa('fake-jpeg-bytes') },
    });

    expect(res.ranOn).toBe('device');
    expect(res.text).toContain('"remove"');
    expect(promptSpy).toHaveBeenCalledTimes(2);
    expect(promptSpy.mock.calls[1]![0]).toBe('remove this');
    expect(destroySpy).toHaveBeenCalledTimes(2);
  });
});

// Regressions from the 2026-11-28 live Draw-a-Note audit (real browser, real custom iframe).
describe('reel.note.local surgical edits (audit 2026-11-28)', () => {
  const custom: ReelScene = {
    id: 's-audit-custom',
    startMs: 0,
    endMs: 4000,
    layout: 'split',
    bg: 'dark',
    content: {
      template: 'custom',
      title: 'Inside the White House',
      brief: 'callout with a count-up stat and two badges',
      html:
        '<div class="scene"><p class="kicker">INSIDE STORY</p><h1>Inside the <em>White</em> House</h1>' +
        '<div class="stat"><span class="count">0%</span><span class="unit">of rooms restored</span></div>' +
        '<div class="badges"><span class="pill">SOUTH PORTICO</span><span class="pill">EST. 1800</span></div></div>',
      css: '.scene{}',
      script:
        "const c = root.querySelector('.count');\nreturn { seek(t) { const k = Math.min(1, t / 1200); c.textContent = Math.round(40 * k) + \"%\"; } };",
    },
  };
  const counter = SAMPLE_SCENES[0]!;
  const headline: ReelScene = {
    id: 's-audit-headline',
    startMs: 0,
    endMs: 3000,
    layout: 'split',
    tag: 'TOOLS',
    content: { template: 'headline', kicker: 'NEW', title: 'Ship faster with AI', sub: 'Zero setup needed' },
  };
  const ctxOf = (scene: ReelScene) => reelNoteContext(scene, WORDS, 'mono');
  const html = (r: { scene: ReelScene }) =>
    r.scene.content.template === 'custom' ? r.scene.content.html : '';

  it('"remove this" on one circled badge removes only that badge even when Nano says to="graphic"', () => {
    const res = applyReelNoteLocal(
      ctxOf(custom),
      { action: 'edit', field: 'remove', to: 'graphic', message: 'Removed the graphic' },
      { circledTexts: ['SOUTH PORTICO'], noteText: 'remove this' },
    );
    expect(res.changed).toBe(true);
    expect(res.scene.content.template).toBe('custom');
    expect(html(res)).toMatch(/display:none[^>]*>SOUTH PORTICO/);
    expect(html(res)).toContain('EST. 1800');
    expect(res.message).toBe('Removed "SOUTH PORTICO"');
  });

  it('never clears the scene when the circled part cannot be removed (escalates instead)', () => {
    const res = applyReelNoteLocal(
      ctxOf(headline),
      { action: 'edit', field: 'remove', message: 'Removed it' },
      { circledTexts: ['Ship faster with AI'], noteText: 'remove this' },
    );
    expect(res.escalate).toBe(true);
    expect(res.scene).toBe(headline);
    const det = tryDeterministicReelNote(ctxOf(headline), 'remove this', {
      circledTexts: ['Ship faster with AI'],
    });
    expect(det).toBeNull();
  });

  it('"remove this" on a built-in kicker removes the kicker only', () => {
    const det = tryDeterministicReelNote(ctxOf(headline), 'remove this', { circledTexts: ['new'] });
    expect(det?.scene.content).toEqual({ template: 'headline', title: 'Ship faster with AI', sub: 'Zero setup needed' });
  });

  it('still clears the whole graphic when the note asks for it or the circle covers everything', () => {
    const asked = applyReelNoteLocal(
      ctxOf(custom),
      { action: 'edit', field: 'remove', to: 'graphic', message: 'Removed the graphic' },
      { circledTexts: ['SOUTH PORTICO'], noteText: 'remove the whole graphic' },
    );
    expect(asked.scene.content.template).toBe('none');
    const all = tryDeterministicReelNote(ctxOf(headline), 'remove this', {
      circledTexts: ['new', 'Ship faster with AI', 'Zero setup needed'],
    });
    expect(all?.scene.content.template).toBe('none');
  });

  it('hides a script-drawn count-up the user circled ("40%" on screen, "0%" in the HTML)', () => {
    const r = hideElementInHtml(
      (custom.content as Extract<ReelScene['content'], { template: 'custom' }>).html,
      '40%',
    );
    expect(r.hit).toBe(true);
    expect(r.next).toMatch(/class="count" style="display:none[^"]*">0%/);
  });

  it('changes a script-drawn stat (number literal and unit) for "update stat to 300ms"', () => {
    const res = applyReelNoteLocal(ctxOf(custom), {
      action: 'edit',
      field: 'replace',
      from: '40%',
      to: '300ms',
      message: 'Updated',
    });
    expect(res.changed).toBe(true);
    const c = res.scene.content as Extract<ReelScene['content'], { template: 'custom' }>;
    expect(c.script).toContain('Math.round(300 * k) + "ms"');
  });

  it('never half-applies a multi-pair replace (placeholder "Old Headline" is not on screen)', () => {
    const res = applyReelNoteLocal(ctxOf(custom), {
      action: 'edit',
      field: 'replace',
      from: 'Old Headline || 40%',
      to: 'SHIP IN 60 SECONDS || 300ms',
      bg: 'light',
      message: 'Updated',
    });
    expect(res.escalate).toBe(true);
    expect(res.scene).toBe(custom);
  });

  it('does not report a bg-only change as a landed text edit', () => {
    const res = applyReelNoteLocal(ctxOf(headline), {
      action: 'edit',
      field: 'replace',
      from: 'Not on screen',
      to: 'x',
      bg: 'light',
      message: 'Updated',
    });
    expect(res.escalate).toBe(true);
  });

  it('generic "headline || stat" pairs land on custom and counter scenes', () => {
    const out: ReelNoteLocalOutput = {
      action: 'edit',
      field: 'replace',
      from: 'headline || stat',
      to: 'SHIP IN 60 SECONDS || 300ms',
      bg: 'light',
      message: 'Updated',
    };
    // The live hit-test hands the on-screen value ("40%"), not the HTML's first frame ("0%").
    const onCustom = applyReelNoteLocal(ctxOf(custom), out, { circledTexts: ['40%'] });
    const c = onCustom.scene.content as Extract<ReelScene['content'], { template: 'custom' }>;
    expect(c.html).toContain('<h1>SHIP IN 60 SECONDS</h1>');
    expect(c.script).toContain('Math.round(300 * k) + "ms"');
    // Without it, editing the "0%" placeholder would change nothing on screen: escalate instead.
    expect(applyReelNoteLocal(ctxOf(custom), out).escalate).toBe(true);
    expect(onCustom.scene.bg).toBe('light');
    const onCounter = applyReelNoteLocal(ctxOf(counter), out);
    expect(onCounter.scene.content).toMatchObject({ label: 'SHIP IN 60 SECONDS', value: 300, suffix: 'ms' });
  });

  it('reads custom texts as the circle does and never flattens an element the script looks up', () => {
    const c = custom.content as Extract<ReelScene['content'], { template: 'custom' }>;
    const texts = extractCustomHtmlTexts(c.html, c.script);
    expect(texts).toEqual(['INSIDE STORY', 'Inside the White House', '0%', 'of rooms restored', 'SOUTH PORTICO', 'EST. 1800']);
    // A container match would rewrite `.stat` and delete `.count`, which the script queries.
    expect(replaceTextInHtml(c.html, '0% of rooms restored', '300ms', c.script).hit).toBe(false);
    expect(replaceTextInHtml(c.html, 'Inside the White House', 'SHIP IT', c.script).next).toContain('<h1>SHIP IT</h1>');
  });

  it('parses the compound note from the live failure report exactly (counter and custom)', () => {
    const note = 'change headline to SHIP IN 60 SECONDS, make it light, and update stat to 300ms';
    const onCounter = tryCompoundReelNote(ctxOf(counter), note);
    expect(onCounter?.clauses).toBe(3);
    expect(onCounter?.applied.scene.content).toMatchObject({ label: 'SHIP IN 60 SECONDS', value: 300, suffix: 'ms' });
    expect(onCounter?.applied.scene.bg).toBe('light');
    const onCustom = tryCompoundReelNote(ctxOf(custom), note, { circledTexts: ['40%'] });
    const c = onCustom?.applied.scene.content as Extract<ReelScene['content'], { template: 'custom' }>;
    expect(c.html).toContain('SHIP IN 60 SECONDS');
    expect(c.script).toContain('Math.round(300 * k) + "ms"');
    expect(onCustom?.applied.scene.bg).toBe('light');
  });

  it('compound parser changes nothing when any clause is not understood or does not land', () => {
    expect(tryCompoundReelNote(ctxOf(counter), 'change headline to X and add a rocket animation')).toBeNull();
    expect(tryCompoundReelNote(ctxOf(headline), 'make it light and update stat to 300ms')).toBeNull();
  });

  it('removes a circled SVG symbol in a custom scene even if Nano hallucinates from="speaker" or says to="element"', () => {
    const symSelector = '#mp-scene > div:nth-child(1) > svg:nth-child(2)';
    const circledElements = [
      { selector: symSelector, kind: 'icon' as const, label: 'svg symbol (48x48)' },
    ];
    // Case A: Nano hallucinates `from: "speaker"` (the exact live bug!).
    const hallucinated = applyReelNoteLocal(
      ctxOf(custom),
      { action: 'edit', field: 'remove', from: 'speaker', message: 'Removed symbol' },
      { circledElements, noteText: 'remove this symbol' },
    );
    expect(hallucinated.changed).toBe(true);
    expect(hallucinated.escalate).toBe(false);
    expect(hallucinated.scene.content.template).toBe('custom');
    const cssA = (hallucinated.scene.content as Extract<ReelScene['content'], { template: 'custom' }>).css;
    expect(cssA).toContain(`${symSelector} { display: none !important;`);

    // Case B: Nano cleanly emits `to: "element"`.
    const clean = applyReelNoteLocal(
      ctxOf(custom),
      { action: 'edit', field: 'remove', to: 'element', message: 'Removed the symbol' },
      { circledElements, noteText: 'remove this symbol' },
    );
    expect(clean.changed).toBe(true);
    expect((clean.scene.content as Extract<ReelScene['content'], { template: 'custom' }>).css).toContain(symSelector);

    // Case C: deterministic fallback also handles "remove this symbol".
    const det = tryDeterministicReelNote(ctxOf(custom), 'remove this symbol', { circledElements });
    expect(det?.changed).toBe(true);
  });

  it('restyles any circled SVG symbol or badge in a custom scene (color, scale, nudge, no border) and blocks unsafe CSS', () => {
    const symSelector = '#mp-scene > div:nth-child(1) > svg:nth-child(2)';
    const circledElements = [
      { selector: symSelector, kind: 'icon' as const, label: 'svg symbol (48x48)' },
    ];
    const styled = applyReelNoteLocal(
      ctxOf(custom),
      {
        action: 'edit',
        field: 'style',
        to: 'color:#FF6A3D; transform:scale(1.3)',
        message: 'Made symbol coral and bigger',
      },
      { circledElements, noteText: 'make this coral and bigger' },
    );
    expect(styled.changed).toBe(true);
    const css = (styled.scene.content as Extract<ReelScene['content'], { template: 'custom' }>).css;
    expect(css).toContain('color: #FF6A3D !important;');
    expect(css).toContain('transform: scale(1.3) !important;');
    expect(css).toContain('transform-box: fill-box !important;');
    expect(css).toContain('[stroke]:not([stroke="none"]) { stroke: #FF6A3D !important; }');

    // Natural keywords fallback ("make this gold and move it up") also works cleanly.
    const kw = tryDeterministicReelNote(ctxOf(custom), 'make this gold and move it up', { circledElements });
    expect(kw?.changed).toBe(true);
    const kwCss = (kw!.scene.content as Extract<ReelScene['content'], { template: 'custom' }>).css;
    expect(kwCss).toContain('#eab308');
    expect(kwCss).toContain('translateY(-28px)');

    // Rejects malicious CSS / invalid selectors.
    const unsafe = applyReelNoteLocal(
      ctxOf(custom),
      { action: 'edit', field: 'style', to: 'background:url(https://evil.com/x)', message: 'bad' },
      { circledElements, noteText: 'bad' },
    );
    expect(unsafe.changed).toBe(false);
    expect(unsafe.escalate).toBe(true);
  });

  it('hides badges containing an inline <svg> icon and removes built-in template icons when called "symbol" or "emoji"', () => {
    const badgeHtml =
      '<div class="scene"><div class="pill"><svg width="16" height="16"><path d="M1 1"/></svg><span>99% LOCK</span></div></div>';
    expect(hideElementInHtml(badgeHtml, '99% LOCK').hit).toBe(true);

    const counterWithIcon: ReelScene = {
      ...counter,
      content: { ...counter.content, icon: 'zap' } as ReelScene['content'],
    };
    const removed = tryDeterministicReelNote(ctxOf(counterWithIcon), 'remove this symbol');
    expect(removed?.changed).toBe(true);
    expect((removed?.scene.content as { icon?: string }).icon).toBeUndefined();
  });

  it('keeps "speaker" out of Nano prompt when graphic elements/texts are circled', () => {
    const input = reelNoteLocalInput(ctxOf(custom), {
      noteText: 'remove this symbol',
      parts: ['graphic', 'speaker'],
      circledElements: [{ selector: '#mp-scene > svg:nth-child(1)', kind: 'icon', label: 'svg symbol (48x48)' }],
    });
    const prompt = reelNoteLocalPromptV1(input);
    expect(prompt).toContain('Circled elements: #1 [icon: svg symbol (48x48)]');
    expect(prompt).not.toContain('Circled: graphic, speaker');
    expect(prompt).toContain('Circled: graphic');
  });

  it('never writes CSS specs into headline accent text; applies scoped scene.css on built-in templates instead', () => {
    // Exact live bug: Nano returned CSS in `field: "style"` on a built-in `headline` template.
    const smaller = applyReelNoteLocal(
      ctxOf(headline),
      { action: 'edit', field: 'style', to: 'transform:scale(0.8)', message: 'Made it smaller' },
      { noteText: 'make it smaller' },
    );
    expect(smaller.changed).toBe(true);
    expect(smaller.scene.content).toEqual(headline.content); // Never corrupted title/accent!
    expect(smaller.scene.css).toContain('transform: scale(0.8) !important;');

    const smallerNormal = applyReelNoteLocal(
      ctxOf(headline),
      {
        action: 'edit',
        field: 'style',
        to: 'font-size: smaller; font-weight: normal',
        message: 'Made it smaller and normal weight',
      },
      { noteText: 'make it smaller and not bold' },
    );
    expect(smallerNormal.changed).toBe(true);
    expect(smallerNormal.scene.content).toEqual(headline.content);
    expect(smallerNormal.scene.css).toContain('scale(0.8)');
    expect(smallerNormal.scene.css).toContain('font-weight: 400 !important;');

    // Plain-English fallback also works cleanly on built-in templates without touching text.
    const det = tryDeterministicReelNote(ctxOf(headline), 'make it smaller and not bold');
    expect(det?.changed).toBe(true);
    expect(det?.scene.content).toEqual(headline.content);
    expect(det?.scene.css).toContain('scale(0.8)');
    expect(det?.scene.css).toContain('font-weight: 400 !important;');

    // Exact IMG_4118.jpg regression: Nano misroutes CSS into `field: "title"` or `field: "replace"`!
    const misroutedTitle = applyReelNoteLocal(
      ctxOf(headline),
      {
        action: 'edit',
        field: 'title',
        to: 'font-size: smaller; font-weight: normal',
        message: 'Made smaller and not bold',
      },
      { noteText: 'make it smaller and not bold' },
    );
    expect(misroutedTitle.changed).toBe(true);
    expect(misroutedTitle.scene.content).toEqual(headline.content);
    expect(misroutedTitle.scene.css).toContain('scale(0.8)');
    expect(misroutedTitle.scene.css).toContain('font-weight: 400 !important;');

    const misroutedReplace = applyReelNoteLocal(
      ctxOf(headline),
      {
        action: 'edit',
        field: 'replace',
        from: 'AI edits your reel',
        to: 'transform: scale(0.8)',
        message: 'Made smaller',
      },
      { noteText: 'make it smaller' },
    );
    expect(misroutedReplace.changed).toBe(true);
    expect(misroutedReplace.scene.content).toEqual(headline.content);
    expect(misroutedReplace.scene.css).toContain('scale(0.8)');

    // Literal colons in real text edits ("Step 1: Go", "3:00 PM") are NOT treated as CSS!
    const literalColon = applyReelNoteLocal(
      ctxOf(headline),
      { action: 'edit', field: 'title', to: 'Step 1: Go', message: 'Updated title' },
      { noteText: 'change title to Step 1: Go' },
    );
    expect(literalColon.changed).toBe(true);
    expect((literalColon.scene.content as { title: string }).title).toBe('Step 1: Go');
    expect(literalColon.scene.css).toBeUndefined();

    // Custom scenes: misrouted CSS in `field: "title"` scales proportionally + unbolds descendants,
    // and plain English `"not bold"` produces 400 (never 800)!
    const customTarget = [
      { selector: '#mp-scene > div:nth-child(1) > h1:nth-child(2)', kind: 'text' as const, label: 'h1 "Title"' },
    ];
    const customMisrouted = applyReelNoteLocal(
      ctxOf(custom),
      { action: 'edit', field: 'title', to: 'font-size: smaller; font-weight: normal', message: 'Styled' },
      { circledElements: customTarget, noteText: 'make it smaller and not bold' },
    );
    expect(customMisrouted.changed).toBe(true);
    const customNext = customMisrouted.scene.content as Extract<ReelScene['content'], { template: 'custom' }>;
    expect(customNext.html).toBe((custom.content as Extract<ReelScene['content'], { template: 'custom' }>).html);
    expect(customNext.css).toContain('transform: scale(0.8) !important;');
    expect(customNext.css).toContain(`${customTarget[0]!.selector}, ${customTarget[0]!.selector} * { font-weight: 400 !important; }`);

    const customNotBold = applyReelNoteLocal(
      ctxOf(custom),
      { action: 'edit', field: 'style', to: 'not bold', message: 'Unbolded' },
      { circledElements: customTarget, noteText: 'not bold' },
    );
    expect(customNotBold.changed).toBe(true);
    const customNotBoldCss = (customNotBold.scene.content as Extract<ReelScene['content'], { template: 'custom' }>).css;
    expect(customNotBoldCss).toContain('font-weight: 400 !important;');
    expect(customNotBoldCss).not.toContain('font-weight: 800');

    // Exact IMG_4119.jpg regression: Nano hallucinates optional `template: "headline"`, `bg`, `layout`
    // alongside `field: "style", to: "font-weight:400"` on a custom or counter scene!
    // Must NEVER wipe out the custom graphic into a headline titled "FONT-WEIGHT:400", and must
    // NEVER flip layout or bg when the note didn't ask for it!
    const customHallucinatedTemplate = applyReelNoteLocal(
      ctxOf(custom),
      {
        action: 'edit',
        field: 'style',
        template: 'headline',
        bg: 'light',
        layout: 'split',
        to: 'font-weight:400',
        message: 'Made not bold',
      },
      { circledElements: customTarget, noteText: 'make this not bold' },
    );
    expect(customHallucinatedTemplate.changed).toBe(true);
    expect(customHallucinatedTemplate.scene.content.template).toBe('custom');
    expect(customHallucinatedTemplate.scene.layout).toBe(custom.layout);
    expect(customHallucinatedTemplate.scene.bg).toBe(custom.bg);
    expect(
      (customHallucinatedTemplate.scene.content as Extract<ReelScene['content'], { template: 'custom' }>).css,
    ).toContain('font-weight: 400 !important;');

    // Built-in surgical element styling: when a specific child selector is circled, ONLY that child is styled.
    const builtInTitleOnly = applyReelNoteLocal(
      ctxOf(headline),
      { action: 'edit', field: 'style', to: 'color:#FF6A3D; font-weight:400', message: 'Styled title' },
      {
        circledTexts: ['AI edits your reel'],
        circledElements: [{ selector: '> div:nth-child(1) > div:nth-child(2)', kind: 'text', label: 'div "AI edits your reel"' }],
        noteText: 'make this coral and not bold',
      },
    );
    expect(builtInTitleOnly.changed).toBe(true);
    expect(builtInTitleOnly.scene.css).toContain(
      `[data-reel-scene="${headline.id}"] [data-reel-part="graphic"] > div:nth-child(1) > div:nth-child(2)`,
    );
    expect(builtInTitleOnly.scene.css).not.toContain(
      `[data-reel-scene="${headline.id}"] [data-reel-part="graphic"] * {`,
    );

    // Style-property removal ("remove bold", "remove border") must NEVER hide the element itself!
    const removeBold = applyReelNoteLocal(
      ctxOf(custom),
      { action: 'edit', field: 'remove', from: 'bold', message: 'Removed bold' },
      { circledElements: customTarget, noteText: 'remove bold' },
    );
    expect(removeBold.changed).toBe(true);
    const removeBoldCss = (removeBold.scene.content as Extract<ReelScene['content'], { template: 'custom' }>).css;
    expect(removeBoldCss).toContain('font-weight: 400 !important;');
    expect(removeBoldCss).not.toContain('display: none');

    const removeBorder = tryDeterministicReelNote(ctxOf(custom), 'remove the border', {
      circledElements: customTarget,
    });
    expect(removeBorder?.changed).toBe(true);
    const removeBorderCss = (removeBorder!.scene.content as Extract<ReelScene['content'], { template: 'custom' }>).css;
    expect(removeBorderCss).toContain('border: none !important;');
    expect(removeBorderCss).not.toContain('display: none');

    // Named color fallback ("make it coral") works even if Nano escalates!
    const coralDet = tryDeterministicReelNote(ctxOf(headline), 'make it coral');
    expect(coralDet?.changed).toBe(true);
    expect(coralDet?.scene.css).toContain('#ff6a3d');
  });
});
