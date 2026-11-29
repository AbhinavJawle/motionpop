/**
 * `reel.note.local` — compact, multimodal on-device Gemini Nano handler for talking-head reel
 * frame notes. Runs via Firebase AI Logic / Chrome Prompt API (`ONLY_ON_DEVICE`, 0 credits, works
 * offline). What it handles reliably (audit 2026-11-28): whole-graphic removal, removing one or a
 * few circled texts / list items / tag / kicker, single text and number edits on the built-in
 * templates, bg/layout flips, caption/hook/tag edits, icon picks and template-native toggles.
 * Multi-edit notes ("change X, make it light and set Y") are parsed deterministically by
 * `tryCompoundReelNote` before Nano is asked, because a 3–4B model drops clauses. On `custom`
 * (AI-written) scenes, edits depend on the scene's structure: static HTML text and a count-up whose
 * number literal appears once in the script are patchable; anything else the script draws, and
 * any new layout, illustration or redesign, escalates to the cloud instead of half-applying.
 */
import {
  REEL_ICONS,
  ReelBgSchema,
  ReelLayoutSchema,
  ReelSceneSchema,
  type ReelScene,
} from '@motionpop/schemas';
import { z } from 'zod';
import type { Router, TaskDef } from '../router';
import { findWordRun, type ReelNoteContext } from './note';
import { cut } from './text';

export const REEL_NOTE_LOCAL_PROMPT_VERSION = 'v9';

export interface CircledElementInfo {
  selector: string;
  kind: 'svg' | 'icon' | 'image' | 'badge' | 'text' | 'box';
  label: string;
  text?: string | undefined;
}

export const ReelNoteLocalInputSchema = z.object({
  look: z.enum(['mono', 'cream']),
  noteText: z.string().trim().min(1).max(300),
  sceneTemplate: z.string().max(32),
  sceneLayout: ReelLayoutSchema,
  sceneBg: ReelBgSchema.optional(),
  sceneTag: z.string().max(40).optional(),
  sceneTexts: z.array(z.string().max(120)).max(12),
  sceneValue: z.number().finite().optional(),
  circledParts: z.array(z.enum(['graphic', 'speaker', 'caption', 'tag', 'hook'])).max(5).optional(),
  circledTexts: z.array(z.string().max(80)).max(6).optional(),
  circledElements: z.array(z.string().max(80)).max(4).optional(),
  caption: z.string().max(120).optional(),
  hook: z.string().max(80).optional(),
  /** Optional cropped JPEG of the circled region (Nano supports JPEG input). */
  image: z.string().min(16).optional(),
});
export type ReelNoteLocalInput = z.infer<typeof ReelNoteLocalInputSchema>;

export const ReelNoteLocalFieldSchema = z.enum([
  'remove',
  'title',
  'kicker',
  'sub',
  'tag',
  'bg',
  'layout',
  'hook',
  'value',
  'replace',
  'caption',
  'add_item',
  'remove_item',
  'icon',
  'style',
  'swap',
]);
export type ReelNoteLocalField = z.infer<typeof ReelNoteLocalFieldSchema>;

/** Built-in text/data templates Nano can cleanly swap into (never custom code or fetched media). */
export const ReelNoteLocalSwapTemplateSchema = z.enum([
  'headline',
  'counter',
  'punch',
  'cta',
  'list',
  'checklist',
  'compare',
  'statement',
  'quote',
  'progress',
  'terminal',
  'chart',
  'flow',
]);
export type ReelNoteLocalSwapTemplate = z.infer<typeof ReelNoteLocalSwapTemplateSchema>;

/**
 * Flat depth-1 output schema sized for Chrome Gemini Nano's constrained decoding:
 * 2 required properties + 6 optional properties (strictly <= MAX_OPTIONAL = 6), max enum = 16,
 * and numeric `maxLength` on every free-text string (spec 39 AI QA).
 */
export const ReelNoteLocalOutputSchema = z.object({
  action: z.enum(['edit', 'escalate']),
  message: z.string().max(140),
  field: ReelNoteLocalFieldSchema.optional(),
  to: z.string().max(160).optional(),
  from: z.string().max(80).optional(),
  bg: ReelBgSchema.optional(),
  layout: ReelLayoutSchema.optional(),
  template: ReelNoteLocalSwapTemplateSchema.optional(),
});
export type ReelNoteLocalOutput = z.infer<typeof ReelNoteLocalOutputSchema>;

export const REEL_NOTE_LOCAL_SYSTEM_V1 = `You edit one video scene on-device from the user's short note, circled elements, and optional cropped image.
Reply with ONLY flat JSON matching the schema.

ALWAYS prefer action="edit" whenever ANY capability below fits — INCLUDING when Template is "custom":
- Remove ONE circled visual element (any symbol, icon, emoji, SVG, arrow, shape, badge, image, box): field="remove", to="element" (or to="icon" for a built-in template icon)
- Remove ONE named/circled text: field="remove", from="exact visible text"
- Remove a specific part: field="remove", to="tag"|"hook"|"kicker"|"sub"|"strike"|"icon"|"element"
- Remove the ENTIRE graphic ("remove graphic", "delete whole card", "just show me"): field="remove", to="graphic"
- Restyle ANY circled element (color, fill, stroke, size/scale, bold, italic, uppercase, move/nudge, rotate, opacity, glow, shadow, bg, border, rounded): field="style", to="CSS declarations" (e.g. "color:#FF6A3D; transform:scale(1.3)", "transform:translateY(-24px); border:none", "opacity:0.5")
- Text/numbers: field="title"|"kicker"|"sub"|"tag"|"hook"|"value", to="New text" (to="" removes)
- Replace 1+ visible texts/numbers (" || " between pairs): field="replace", from="exact text"|"headline"|"stat", to="new text"
- Caption typo: field="caption", from="wrong", to="right"
- List/chart items: field="add_item" (to="New item") | field="remove_item" (from="text or 1/2/last")
- Icon pick: field="icon", to="rocket"|"zap"|"flame"|"check"|"sparkles"|"trophy"|"clock"|"brain"|"target"|"trending-up"
- Built-in toggle: field="style", to="bars"|"line"|"left"|"right"|"none"|"swap"|"strike"|"no-strike"|"frame"|"bleed"|"cover"|"screen-window"|"card"|"mute"|"duck"|"solo"|highlight word
- Swap template (text/data): field="swap", template="headline"|"punch"|"cta"|"counter"|"list"|"checklist"|"compare"|"statement"|"quote"|"progress"|"terminal"|"chart"|"flow", to="Title | Item 1; Item 2"
- Combinable on ANY edit: bg="light"|"cream"|"dark", layout="split"|"card"|"pip"|"full"|"speaker"

Examples:
- Circled elements: #1 [icon: svg symbol (48x48)], note "remove this symbol" -> {"action":"edit","field":"remove","to":"element","message":"Removed the symbol"}
- Circled elements: #1 [icon: svg symbol (48x48)], note "make it coral and bigger" -> {"action":"edit","field":"style","to":"color:#FF6A3D; fill:#FF6A3D; transform:scale(1.3)","message":"Made symbol coral and bigger"}
- Note "make it smaller and not bold" -> {"action":"edit","field":"style","to":"transform:scale(0.8); font-weight:400","message":"Made smaller and regular weight"}
- Circled texts: "EST. 1800", note "remove this" -> {"action":"edit","field":"remove","from":"EST. 1800","message":"Removed EST. 1800"}
- "change headline to SHIP FAST, make it light, update stat to 300ms" -> {"action":"edit","field":"replace","from":"headline || stat","to":"SHIP FAST || 300ms","bg":"light","message":"Updated headline, stat, and light bg"}
- "remove the whole graphic" -> {"action":"edit","field":"remove","to":"graphic","message":"Removed the graphic"}

ONLY return action="escalate" for brand-new complex animations, fetching new photos/logos/illustrations, or full artwork redesigns.
Rules:
- NEVER put CSS (like font-size, font-weight, transform, color) in field="title", "kicker", "sub", "tag", "hook", or "replace"; ALWAYS use field="style" for visual/typography styling.
- OMIT "template", "bg", and "layout" unless the user explicitly asked to swap template, background, or layout.
- NEVER put "speaker" in "from" or "to" for field="remove".
- Any circled non-text symbol/emoji/icon/shape/image removal -> field="remove", to="element".
- "remove this"/"delete this" removes ONLY what was circled; use to="graphic" ONLY when user asks for the whole graphic.
- Never invent facts/numbers. Keep message under 10 words.`;

export function reelNoteLocalPromptV1(i: ReelNoteLocalInput): string {
  // Never distract Nano with "speaker" when the circle landed on graphic content/elements/texts.
  const hasGraphicFocus =
    Boolean(i.circledTexts?.length) ||
    Boolean(i.circledElements?.length) ||
    Boolean(i.circledParts?.some((p) => p !== 'speaker'));
  const parts = hasGraphicFocus
    ? i.circledParts?.filter((p) => p !== 'speaker')
    : i.circledParts;
  const lines = [
    `Look: ${i.look} | Template: ${i.sceneTemplate} | Layout: ${i.sceneLayout}${i.sceneBg ? ` | Bg: ${i.sceneBg}` : ''}`,
    ...(parts?.length ? [`Circled: ${parts.join(', ')}`] : []),
    ...(i.circledElements?.length
      ? [`Circled elements: ${i.circledElements.map((e, idx) => `#${idx + 1} [${e}]`).join(', ')}`]
      : []),
    ...(i.circledTexts?.length
      ? [`Circled texts: ${i.circledTexts.map((t) => `"${t}"`).join(', ')}`]
      : []),
    ...(i.sceneTag ? [`Tag: "${i.sceneTag}"`] : []),
    ...(i.sceneValue !== undefined ? [`Counter value: ${i.sceneValue}`] : []),
    ...(i.sceneTexts.length
      ? [`Visible texts: ${i.sceneTexts.map((t) => `"${t}"`).join(', ')}`]
      : []),
    ...(i.hook !== undefined ? [`Hook: "${i.hook}"`] : []),
    ...(i.caption ? [`Caption: "${i.caption}"`] : []),
    `User note: "${i.noteText}"`,
  ];
  return lines.join('\n');
}

export const reelNoteLocalJsonSchema = (): Record<string, unknown> => ({
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['edit', 'escalate'] },
    message: { type: 'string', maxLength: 140 },
    field: {
      type: 'string',
      enum: [
        'remove',
        'title',
        'kicker',
        'sub',
        'tag',
        'bg',
        'layout',
        'hook',
        'value',
        'replace',
        'caption',
        'add_item',
        'remove_item',
        'icon',
        'style',
        'swap',
      ],
    },
    to: { type: 'string', maxLength: 160 },
    from: { type: 'string', maxLength: 80 },
    bg: { type: 'string', enum: ['light', 'cream', 'dark'] },
    layout: { type: 'string', enum: ['split', 'card', 'pip', 'full', 'speaker'] },
    template: {
      type: 'string',
      enum: [
        'headline',
        'counter',
        'punch',
        'cta',
        'list',
        'checklist',
        'compare',
        'statement',
        'quote',
        'progress',
        'terminal',
        'chart',
        'flow',
      ],
    },
  },
  required: ['action', 'message'],
});

export function reelNoteLocalTask(): TaskDef<ReelNoteLocalInput, ReelNoteLocalOutput> {
  return {
    id: 'reel.note.local',
    input: ReelNoteLocalInputSchema,
    output: ReelNoteLocalOutputSchema,
    mode: () => 'ONLY_ON_DEVICE',
    model: (cfg) => cfg.modelFast,
    system: REEL_NOTE_LOCAL_SYSTEM_V1,
    prompt: reelNoteLocalPromptV1,
    jsonSchema: reelNoteLocalJsonSchema,
    cloudCost: () => 0,
    cloudFallback: false,
    maxRepairs: 1,
    promptVersion: REEL_NOTE_LOCAL_PROMPT_VERSION,
    maxOutputTokens: 512,
    media: (i) => (i.image ? { mimeType: 'image/jpeg', base64: i.image } : undefined),
  };
}

/** Collect short visible strings from a reel scene content object (excluding code/media keys). */
const SKIP_KEYS = new Set([
  'template',
  'icon',
  'leftIcon',
  'rightIcon',
  'asset',
  'src',
  'html',
  'css',
  'script',
  'kind',
  'at',
  'url',
  'clipId',
  'fit',
  'audioMode',
  'winner',
]);

function decodeBasicEntities(s: string): string {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&middot;/gi, '·')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–');
}

function escapeHtmlText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripTagsToText(fragment: string): string {
  return decodeBasicEntities(fragment.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
  'path',
  'circle',
  'rect',
  'line',
  'polygon',
  'polyline',
  'ellipse',
  'use',
]);

const TEXT_ELEMENT_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'li',
  'span',
  'div',
  'text',
  'g',
  'button',
  'a',
  'label',
  'th',
  'td',
  'figcaption',
  'strong',
  'small',
  'em',
  'mark',
]);

interface HtmlElemSpan {
  tag: string;
  start: number;
  end: number;
  openTag: string;
  inner: string;
  closeTag: string;
  hiddenByAncestor: boolean;
}

/**
 * Stack-based balanced HTML/SVG element scanner so nested `<div>`/`<g>` trees (like a root
 * `<div class="scene">` wrapping headings, stats, and badges) never get mis-paired by flat regexes.
 */
function scanHtmlElements(html: string): HtmlElemSpan[] {
  const spans: HtmlElemSpan[] = [];
  const stack: {
    tag: string;
    start: number;
    openEnd: number;
    openTag: string;
    hidden: boolean;
  }[] = [];
  const tagRe = /<!--[\s\S]*?-->|<(\/)?([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)(\/)?>/g;
  let inCodeTag: string | null = null;

  for (const m of html.matchAll(tagRe)) {
    if (m.index === undefined) continue;
    const full = m[0];
    if (full.startsWith('<!--')) continue;
    const isClose = Boolean(m[1]);
    const tag = (m[2] ?? '').toLowerCase();
    const attrs = m[3] ?? '';
    const isSelfClosing = Boolean(m[4]) || VOID_HTML_TAGS.has(tag);

    if (inCodeTag) {
      if (isClose && tag === inCodeTag) inCodeTag = null;
      continue;
    }
    if (!isClose && (tag === 'script' || tag === 'style')) {
      if (!isSelfClosing) inCodeTag = tag;
      continue;
    }
    if (!isClose) {
      if (isSelfClosing) continue;
      const parentHidden = stack.length > 0 ? stack[stack.length - 1]!.hidden : false;
      const selfHidden = /display\s*:\s*none/i.test(attrs);
      stack.push({
        tag,
        start: m.index,
        openEnd: m.index + full.length,
        openTag: full,
        hidden: parentHidden || selfHidden,
      });
    } else {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]!.tag === tag) {
          const open = stack[i]!;
          stack.length = i;
          spans.push({
            tag,
            start: open.start,
            end: m.index + full.length,
            openTag: open.openTag,
            inner: html.slice(open.openEnd, m.index),
            closeTag: full,
            hiddenByAncestor: open.hidden,
          });
          break;
        }
      }
    }
  }
  return spans;
}

/** Direct child elements of `el` among `spans` (spans sorted or not). */
function childSpansOf(el: HtmlElemSpan, spans: readonly HtmlElemSpan[]): HtmlElemSpan[] {
  const inside = spans.filter((x) => x !== el && x.start > el.start && x.end <= el.end);
  return inside.filter((x) => !inside.some((y) => y !== x && y.start < x.start && y.end >= x.end));
}

/** The element's own text (its text nodes, without its child elements' text). */
function ownTextOf(el: HtmlElemSpan, spans: readonly HtmlElemSpan[]): string {
  const offset = el.start + el.openTag.length;
  let inner = el.inner;
  for (const k of childSpansOf(el, spans).sort((a, b) => b.start - a.start)) {
    inner = inner.slice(0, k.start - offset) + ' ' + inner.slice(k.end - offset);
  }
  return stripTagsToText(inner);
}

/** The innermost element that strictly contains `el`, or null. */
function parentSpanOf(el: HtmlElemSpan, spans: readonly HtmlElemSpan[]): HtmlElemSpan | null {
  let best: HtmlElemSpan | null = null;
  for (const x of spans) {
    if (x === el || x.start >= el.start || x.end < el.end) continue;
    if (!best || x.start > best.start) best = x;
  }
  return best;
}

/** Class names and ids used inside `fragment` that the script refers to. */
function referencedHooks(fragment: string, script: string): boolean {
  for (const m of fragment.matchAll(/\b(class|id)\s*=\s*["']([^"']+)["']/gi)) {
    const kind = (m[1] ?? '').toLowerCase();
    for (const name of (m[2] ?? '').split(/\s+/).filter(Boolean)) {
      if (kind === 'class' && script.includes(`.${name}`)) return true;
      if (kind === 'id' && (script.includes(`#${name}`) || script.includes(`'${name}'`) || script.includes(`"${name}"`)))
        return true;
    }
  }
  return false;
}

/**
 * Extracts readable visible text strings directly from a `custom` scene's HTML (and short display
 * strings from `script` when HTML has few text nodes) so Gemini Nano can see and surgically patch
 * custom motion graphics without blind escalation.
 */
export function extractCustomHtmlTexts(html: string, script = ''): string[] {
  const out: string[] = [];
  const push = (raw: string) => {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length > 120) return;
    if (out.some((x) => x.toLowerCase() === clean.toLowerCase())) return;
    out.push(clean);
  };

  // 1. Balanced leaf/inline-only elements in document order so `<h1>Inside the <em>White</em> House</h1>` stays intact.
  // One entry per visible text group, as the circle reads it: a leaf, or running text with its
  // inline formatting. Containers ("0% of rooms restored" around two spans) are not texts, and an
  // `<em>` inside running text is part of its sentence, not a text of its own.
  const spans = scanHtmlElements(html).sort((a, b) => a.start - b.start);
  for (const el of spans) {
    if (out.length >= 12) break;
    if (el.hiddenByAncestor || !TEXT_ELEMENT_TAGS.has(el.tag) || el.tag === 'g') continue;
    if (/<(div|section|article|ul|ol|table|svg|img|canvas|figure|header|footer|main|nav)\b/i.test(el.inner)) {
      continue;
    }
    const isLeaf = childSpansOf(el, spans).length === 0;
    if (!isLeaf && !ownTextOf(el, spans)) continue;
    const parent = parentSpanOf(el, spans);
    if (parent && TEXT_ELEMENT_TAGS.has(parent.tag) && ownTextOf(parent, spans)) continue;
    const text = stripTagsToText(el.inner);
    if (text) push(text);
  }

  // 2. Any remaining bare text runs between tags (skipping hidden elements & code blocks).
  if (out.length < 12) {
    const cleaned = html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
    let visibleOnly = cleaned;
    const hiddenSpans = scanHtmlElements(cleaned)
      .filter((s) => s.hiddenByAncestor)
      .sort((a, b) => b.start - a.start);
    for (const hs of hiddenSpans) {
      if (hs.end <= visibleOnly.length) {
        visibleOnly = visibleOnly.slice(0, hs.start) + ' ' + visibleOnly.slice(hs.end);
      }
    }
    for (const m of visibleOnly.matchAll(/>([^<]+)</g)) {
      if (out.length >= 12) break;
      const text = decodeBasicEntities(m[1] ?? '').replace(/\s+/g, ' ').trim();
      if (text && !out.some((x) => x.toLowerCase().includes(text.toLowerCase()))) {
        push(text);
      }
    }
  }

  // 3. If HTML had very few visible texts (script-generated labels), inspect safe script display strings.
  if (out.length < 4 && script) {
    const strRe = /(?:textContent|innerText|title|label|headline|text)\s*[:=]\s*(['"])([^'"\\\n]{2,80})\1/g;
    for (const m of script.matchAll(strRe)) {
      if (out.length >= 12) break;
      const val = (m[2] ?? '').trim();
      if (!val || /^[.#/]|^https?:|^#[0-9a-f]{3,8}$/i.test(val)) continue;
      push(val);
    }
  }

  return out.slice(0, 12);
}

/**
 * Safely replaces visible text inside a `custom` scene's HTML without ever mutating tag names,
 * attributes, CSS, or `<script>` blocks. Replacement text is HTML-escaped.
 */
export function replaceTextInHtml(
  html: string,
  from: string,
  to: string,
  script = '',
): { next: string; hit: boolean } {
  const needle = from.replace(/\s+/g, ' ').trim();
  if (!needle) return { next: html, hit: false };
  const escapedTo = escapeHtmlText(to);
  const pattern = new RegExp(
    needle
      .split(' ')
      .map((part) => escapeRegExp(part))
      .join('\\s+'),
    'i',
  );

  // Pass 1: text runs strictly outside HTML tags and outside <script>/<style> blocks.
  let hit = false;
  let inCodeTag: string | null = null;
  const tokens = html.match(/<[^>]*>|[^<]+/g) ?? [html];
  const rebuilt = tokens.map((tok) => {
    if (tok.startsWith('<')) {
      const open = /^<(script|style)\b/i.exec(tok);
      const close = /^<\/(script|style)\b/i.exec(tok);
      if (open?.[1]) inCodeTag = open[1].toLowerCase();
      else if (close?.[1] && inCodeTag === close[1].toLowerCase()) inCodeTag = null;
      return tok;
    }
    if (inCodeTag || hit) return tok;
    const decoded = decodeBasicEntities(tok);
    if (!pattern.test(decoded)) return tok;
    hit = true;
    return decoded.replace(pattern, escapedTo);
  });
  if (hit) return { next: rebuilt.join(''), hit: true };

  // Pass 2: split inline headings like `Inside the <em>White</em> House` inside nested containers.
  const spans = scanHtmlElements(html).sort((a, b) => a.start - b.start);
  for (const el of spans) {
    if (el.hiddenByAncestor || !TEXT_ELEMENT_TAGS.has(el.tag) || el.tag === 'g') continue;
    if (
      /<(div|section|article|ul|ol|table|svg|img|canvas|figure|header|footer|main|nav|script|style)\b/i.test(
        el.inner,
      )
    ) {
      continue;
    }
    const visible = stripTagsToText(el.inner);
    if (!visible || !pattern.test(visible)) continue;
    // Rewriting the element flattens its children: only running text (own words plus inline
    // formatting), never a container of separate texts, and never children the script looks up
    // (`querySelector('.count')` would return null and the graphic would stop drawing).
    if (childSpansOf(el, spans).length > 0 && !ownTextOf(el, spans)) continue;
    if (referencedHooks(el.inner, script)) continue;
    const replaced = visible.replace(pattern, to).replace(/\s{2,}/g, ' ').trim();
    const next =
      html.slice(0, el.start) +
      `${el.openTag}${escapeHtmlText(replaced)}${el.closeTag}` +
      html.slice(el.end);
    return { next, hit: true };
  }
  return { next: html, hit: false };
}

/**
 * Fallback for script-driven custom scenes: safely replaces matching visible text strictly inside
 * single- or double-quoted JS string literals, escaping quotes/backslashes/newlines.
 */
function replaceTextInScriptStrings(
  script: string,
  from: string,
  to: string,
): { next: string; hit: boolean } {
  const needle = from.replace(/\s+/g, ' ').trim();
  if (!needle || !script) return { next: script, hit: false };
  const pattern = new RegExp(escapeRegExp(needle), 'i');
  let hit = false;
  const next = script.replace(/(['"])((?:\\.|(?!\1)[^\\\r\n])*)\1/g, (full, quote: string, body: string) => {
    if (hit) return full;
    if (/^[.#/]|^https?:|^var\(/i.test(body.trim())) return full;
    if (!pattern.test(body)) return full;
    hit = true;
    const safeTo = to
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, ' ')
      .replace(new RegExp(escapeRegExp(quote), 'g'), `\\${quote}`);
    return `${quote}${body.replace(pattern, safeTo)}${quote}`;
  });
  return { next, hit };
}

/**
 * Count-ups and other numbers the script draws (`Math.round(40 * k) + "%"`): changes the number
 * literal when it appears exactly once, and the unit string literal when the unit changes and that
 * literal appears exactly once. Anything ambiguous is left alone (the note then escalates).
 */
function replaceNumberInScript(
  script: string,
  from: string,
  to: string,
): { next: string; hit: boolean } {
  const miss = { next: script, hit: false };
  const pf = parseCounterValue(from);
  const pt = parseCounterValue(to);
  if (!script || !pf || !pt) return miss;
  const numRe = new RegExp(`(?<![\\w.$])${escapeRegExp(String(pf.value))}(?![\\w.])`, 'g');
  if ([...script.matchAll(numRe)].length !== 1) return miss;
  let next = script.replace(numRe, String(pt.value));
  const swapLiteral = (oldText: string, newText: string): boolean => {
    if (oldText === newText) return true;
    if (!oldText) return false;
    const litRe = new RegExp(`(['"])${escapeRegExp(oldText)}\\1`, 'g');
    if ([...next.matchAll(litRe)].length !== 1) return false;
    next = next.replace(litRe, (_m, q: string) => {
      const safe = newText.replace(/\\/g, '\\\\').replace(new RegExp(escapeRegExp(q), 'g'), `\\${q}`);
      return `${q}${safe}${q}`;
    });
    return true;
  };
  if (!swapLiteral(pf.suffix ?? '', pt.suffix ?? '')) return miss;
  if (!swapLiteral(pf.prefix ?? '', pt.prefix ?? '')) return miss;
  return { next, hit: true };
}

/** True when the script looks up (and so may rewrite) the leaf element showing `text`. */
function scriptDrivesText(html: string, script: string, text: string): boolean {
  if (!/\.(textContent|innerText|innerHTML)\s*=/.test(script)) return false;
  const want = text.replace(/\s+/g, ' ').trim().toLowerCase();
  for (const el of scanHtmlElements(html)) {
    if (/<[a-zA-Z]/.test(el.inner)) continue;
    if (stripTagsToText(el.inner).toLowerCase() !== want) continue;
    const cls = /\bclass\s*=\s*["']([^"']+)["']/i.exec(el.openTag)?.[1]?.split(/\s+/) ?? [];
    const id = /\bid\s*=\s*["']([^"']+)["']/i.exec(el.openTag)?.[1];
    if (cls.some((c) => c && script.includes(`.${c}`))) return true;
    if (id && (script.includes(`#${id}`) || script.includes(`'${id}'`) || script.includes(`"${id}"`))) return true;
  }
  return false;
}

function injectDisplayNone(openTag: string): string {
  const hideDecl = 'display:none !important;visibility:hidden !important;';
  if (/\bstyle\s*=\s*"/i.test(openTag)) {
    return openTag.replace(/\bstyle\s*=\s*"([^"]*)"/i, (_m, cur: string) => {
      const sep = cur.trim().endsWith(';') || cur.trim() === '' ? '' : ';';
      return `style="${cur}${sep}${hideDecl}"`;
    });
  }
  if (/\bstyle\s*=\s*'/i.test(openTag)) {
    return openTag.replace(/\bstyle\s*=\s*'([^']*)'/i, (_m, cur: string) => {
      const sep = cur.trim().endsWith(';') || cur.trim() === '' ? '' : ';';
      return `style='${cur}${sep}${hideDecl}'`;
    });
  }
  if (openTag.endsWith('/>')) {
    return `${openTag.slice(0, -2)} style="${hideDecl}"/>`;
  }
  return `${openTag.slice(0, -1)} style="${hideDecl}">`;
}

/**
 * Surgically hides ONLY the targeted HTML/SVG element (or its immediate pill wrapper whose entire
 * visible text equals `targetText`) inside a `custom` scene while leaving the DOM node in place
 * (so animation `script` selectors never throw `null`) and keeping the rest of the graphic intact.
 */
export function hideElementInHtml(
  html: string,
  targetText: string,
): { next: string; hit: boolean } {
  const needle = targetText.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!needle) return { next: html, hit: false };

  interface Candidate {
    start: number;
    end: number;
    openTag: string;
    inner: string;
    closeTag: string;
    exact: boolean;
    len: number;
  }
  let best: Candidate | null = null;

  for (const el of scanHtmlElements(html)) {
    if (el.hiddenByAncestor || !TEXT_ELEMENT_TAGS.has(el.tag)) continue;
    // Allow small inline icon <svg> inside badges/pills; only skip large layout containers or huge SVGs.
    if (/<(section|article|main|canvas|script|style)\b/i.test(el.inner)) continue;
    if (/<svg\b/i.test(el.inner) && el.inner.length > 1800) continue;
    const visible = stripTagsToText(el.inner).toLowerCase();
    if (!visible || !visible.includes(needle)) continue;
    // Refuse to hide huge outer wrappers that contain much more text than the targeted item.
    if (visible.length > needle.length + 28) continue;
    const exact = visible === needle;
    const hasContainerChild = /<(section|article|main|header|footer|nav|ul|ol|table|svg|canvas)\b/i.test(
      el.inner,
    );
    const cand: Candidate = {
      start: el.start,
      end: el.end,
      openTag: el.openTag,
      inner: el.inner,
      closeTag: el.closeTag,
      exact,
      len: el.end - el.start,
    };
    if (
      !best ||
      (cand.exact && !best.exact) ||
      (cand.exact && best.exact && !hasContainerChild && cand.len > best.len) ||
      (!cand.exact && !best.exact && cand.len < best.len)
    ) {
      best = cand;
    }
  }

  if (!best && /\d/.test(needle)) {
    // A count-up drawn by the script: the HTML holds its first frame ("0%"), the screen showed "40%".
    const shape = new RegExp(
      `^${needle
        .split(/\d+(?:[.,]\d+)*/)
        .map((part) => escapeRegExp(part))
        .join('\\d+(?:[.,]\\d+)*')}$`,
    );
    const matches = scanHtmlElements(html).filter((el) => {
      if (el.hiddenByAncestor || !TEXT_ELEMENT_TAGS.has(el.tag)) return false;
      if (/<[a-zA-Z]/.test(el.inner)) return false;
      return shape.test(stripTagsToText(el.inner).toLowerCase());
    });
    if (matches.length === 1) {
      const m = matches[0]!;
      best = {
        start: m.start,
        end: m.end,
        openTag: m.openTag,
        inner: m.inner,
        closeTag: m.closeTag,
        exact: false,
        len: m.end - m.start,
      };
    }
  }
  if (!best) return { next: html, hit: false };
  const patchedOpen = injectDisplayNone(best.openTag);
  const next =
    html.slice(0, best.start) +
    patchedOpen +
    best.inner +
    best.closeTag +
    html.slice(best.end);
  return { next, hit: true };
}

export function extractSceneTexts(content: unknown): string[] {
  if (content && typeof content === 'object') {
    const tpl = (content as { template?: unknown }).template;
    if (tpl === 'custom' && typeof (content as { html?: unknown }).html === 'string') {
      const c = content as { html: string; script?: string; title?: string };
      const fromHtml = extractCustomHtmlTexts(
        c.html,
        typeof c.script === 'string' ? c.script : '',
      );
      if (fromHtml.length > 0) return fromHtml;
      return typeof c.title === 'string' && c.title.trim() ? [c.title.trim().slice(0, 120)] : [];
    }
  }
  const out: string[] = [];
  const push = (raw: string) => {
    const t = raw.trim().slice(0, 120);
    if (t && out.length < 12 && !out.includes(t)) out.push(t);
  };
  if (content && typeof content === 'object') {
    const c = content as Record<string, unknown>;
    if (c.template === 'counter' && typeof c.value === 'number' && Number.isFinite(c.value)) {
      const formatted = `${typeof c.prefix === 'string' ? c.prefix : ''}${c.value}${typeof c.suffix === 'string' ? c.suffix : ''}`.trim();
      if (formatted) push(formatted);
    } else if (c.template === 'chart' && Array.isArray(c.points)) {
      if (typeof c.title === 'string') push(c.title);
      const unit = typeof c.unit === 'string' ? c.unit : '';
      for (const pt of c.points) {
        if (pt && typeof pt === 'object') {
          const p = pt as { label?: unknown; value?: unknown };
          if (typeof p.label === 'string' && typeof p.value === 'number') {
            push(`${p.label}: ${p.value}${unit}`);
          }
        }
      }
      return out;
    }
  }
  const walk = (v: unknown, depth: number) => {
    if (out.length >= 12 || depth > 3) return;
    if (typeof v === 'string') {
      push(v);
    } else if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (!SKIP_KEYS.has(k)) walk(x, depth + 1);
      }
    }
  };
  walk(content, 0);
  return out;
}

/** Build the compact input for `reel.note.local` from a scene context. */
export function reelNoteLocalInput(
  ctx: ReelNoteContext,
  p: {
    noteText: string;
    parts?: readonly ('graphic' | 'speaker' | 'caption' | 'tag' | 'hook')[] | undefined;
    circledTexts?: readonly string[] | undefined;
    circledElements?: readonly CircledElementInfo[] | undefined;
    caption?: string | undefined;
    hook?: string | undefined;
    image?: string | undefined;
  },
): ReelNoteLocalInput {
  const { scene } = ctx;
  const value =
    scene.content.template === 'counter' && typeof scene.content.value === 'number'
      ? scene.content.value
      : undefined;
  const circledTexts = p.circledTexts
    ?.map((t) => t.trim().slice(0, 80))
    .filter((t) => t.length > 0)
    .slice(0, 6);
  const circledElements = p.circledElements
    ?.map((e) => `${e.kind}: ${e.label}`.slice(0, 80))
    .filter((s) => s.length > 0)
    .slice(0, 4);
  return ReelNoteLocalInputSchema.parse({
    look: ctx.look,
    noteText: p.noteText.slice(0, 300),
    sceneTemplate: scene.content.template.slice(0, 32),
    sceneLayout: scene.layout,
    ...(scene.bg ? { sceneBg: scene.bg } : {}),
    ...(scene.tag ? { sceneTag: scene.tag.slice(0, 40) } : {}),
    sceneTexts: extractSceneTexts(scene.content),
    ...(value !== undefined ? { sceneValue: value } : {}),
    ...(p.parts?.length ? { circledParts: p.parts.slice(0, 5) } : {}),
    ...(circledTexts?.length ? { circledTexts } : {}),
    ...(circledElements?.length ? { circledElements } : {}),
    ...(p.caption ? { caption: p.caption.slice(0, 120) } : {}),
    ...(p.hook !== undefined ? { hook: p.hook.slice(0, 80) } : {}),
    ...(p.image && p.image.length >= 16 ? { image: p.image } : {}),
  });
}

function replaceTextInObject(
  obj: unknown,
  from: string,
  to: string,
  depth = 0,
): { next: unknown; hit: boolean } {
  if (depth > 4) return { next: obj, hit: false };
  if (typeof obj === 'string') {
    const idx = obj.toLowerCase().indexOf(from.toLowerCase());
    if (idx === -1) return { next: obj, hit: false };
    const replaced = (obj.slice(0, idx) + to + obj.slice(idx + from.length)).replace(/\s{2,}/g, ' ').trim();
    return { next: replaced, hit: true };
  }
  if (Array.isArray(obj)) {
    let hit = false;
    const next = obj.map((item) => {
      const r = replaceTextInObject(item, from, to, depth + 1);
      if (r.hit) hit = true;
      return r.next;
    });
    return { next, hit };
  }
  if (obj && typeof obj === 'object') {
    let hit = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SKIP_KEYS.has(k)) {
        out[k] = v;
        continue;
      }
      const r = replaceTextInObject(v, from, to, depth + 1);
      if (r.hit) hit = true;
      out[k] = r.next;
    }
    return { next: out, hit };
  }
  return { next: obj, hit: false };
}

/** Parses `"98"`, `"98%"`, `"$3.5M"`, `"-12.5"` into counter parts; null if not a valid number. */
function parseCounterValue(raw: string): { value: number; prefix?: string; suffix?: string } | null {
  const m = /^\s*([^\d+-]{0,6})([+-]?\d[\d,]*(?:\.\d+)?)\s*([^\d\s]{0,8})\s*$/.exec(raw);
  if (!m?.[2]) return null;
  const num = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(num) || Math.abs(num) > 1e12) return null;
  const prefix = m[1]?.trim() || undefined;
  const suffix = m[3]?.trim() || undefined;
  return {
    value: num,
    ...(prefix ? { prefix } : {}),
    ...(suffix ? { suffix } : {}),
  };
}

const VALID_ICONS = new Set<string>(REEL_ICONS);
const ICON_ALIASES: Record<string, string> = {
  fire: 'flame',
  hot: 'flame',
  lightning: 'zap',
  bolt: 'zap',
  fast: 'zap',
  speed: 'zap',
  magic: 'wand-sparkles',
  ai: 'sparkles',
  idea: 'lightbulb',
  money: 'coins',
  cash: 'banknote',
  dollar: 'banknote',
  growth: 'trending-up',
  chart: 'chart-line',
  bar: 'chart-column',
  bars: 'chart-column',
  pie: 'chart-pie',
  win: 'trophy',
  winner: 'trophy',
  king: 'crown',
  love: 'heart',
  like: 'thumbs-up',
  people: 'users',
  team: 'users',
  person: 'user',
  time: 'clock',
  stopwatch: 'timer',
  tick: 'check',
  checkmark: 'check',
  done: 'check',
  code: 'terminal',
  console: 'terminal',
  warning: 'triangle-alert',
  alert: 'triangle-alert',
  no: 'ban',
  stop: 'ban',
};

function resolveLocalIcon(raw: string): string | null {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/^icon[:\s-]+/, '')
    .replace(/[\s_]+/g, '-');
  if (!clean) return null;
  if (VALID_ICONS.has(clean)) return clean;
  const alias = ICON_ALIASES[clean];
  if (alias && VALID_ICONS.has(alias)) return alias;
  return null;
}

function fit(s: string | undefined, max: number, fallback = ''): string {
  const trimmed = cut(s, max)?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

function cueAt(scene: ReelScene, index: number, total: number): number {
  const span = Math.max(400, scene.endMs - scene.startMs);
  return Math.round(
    scene.startMs + Math.min(span - 150, 180 + index * Math.min(600, span / Math.max(2, total + 1))),
  );
}

function splitListParts(raw: string, maxLen: number, maxCount: number): string[] {
  return raw
    .split(/[;•\n]|,\s+/)
    .map((s) => fit(s.replace(/^[-*•\d.)]+\s*/, ''), maxLen))
    .filter((s) => s.length > 0)
    .slice(0, maxCount);
}

/** Build a schema-valid content object when swapping to one of the 13 built-in text/data templates. */
function buildSwappedContent(
  tpl: ReelNoteLocalSwapTemplate,
  scene: ReelScene,
  rawToInput: string,
  rawFrom: string,
): ReelScene['content'] | null {
  const rawTo = looksLikeCssDeclarations(rawToInput) ? '' : rawToInput;
  const existing = extractSceneTexts(scene.content);
  const existingCombined =
    scene.content.template === 'counter'
      ? `${scene.content.prefix ?? ''}${scene.content.value}${scene.content.suffix ?? ''} ${scene.content.label}`.trim()
      : existing[0] ?? '';
  const pipes = rawTo
    .split('|')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  switch (tpl) {
    case 'headline': {
      const title = fit(pipes[0] || existingCombined || existing[0], 60);
      if (!title) return null;
      const kicker = fit(pipes[1] || (rawTo ? undefined : existing[1]), 40) || undefined;
      const sub = fit(pipes[2], 80) || undefined;
      return {
        template: 'headline',
        title,
        ...(kicker ? { kicker } : {}),
        ...(sub ? { sub } : {}),
      };
    }
    case 'punch': {
      const text = fit(pipes[0] || existingCombined || existing[0], 28);
      if (!text) return null;
      const top = fit(pipes[1] || rawFrom || undefined, 28) || undefined;
      return { template: 'punch', text, ...(top ? { top } : {}) };
    }
    case 'cta': {
      const verb =
        pipes.length >= 2
          ? fit(pipes[0], 14, 'Try')
          : rawFrom
            ? fit(rawFrom, 14, 'Try')
            : 'Try';
      const keyword = fit(
        pipes.length >= 2 ? pipes[1] : pipes[0] || existing[0],
        16,
      );
      if (!keyword) return null;
      return { template: 'cta', verb, keyword };
    }
    case 'counter': {
      const numSource = pipes[0] || rawTo || existingCombined;
      const parsedVal = parseCounterValue(numSource);
      if (!parsedVal) return null;
      const label = fit(pipes[1] || existing[0] || 'Key stat', 36, 'Key stat');
      const kicker = fit(pipes[2], 36) || undefined;
      return {
        template: 'counter',
        value: parsedVal.value,
        decimals: Number.isInteger(parsedVal.value) ? 0 : 1,
        prefix: parsedVal.prefix ?? '',
        suffix: parsedVal.suffix ?? '',
        label,
        ...(kicker ? { kicker } : {}),
      };
    }
    case 'list': {
      const title = fit(pipes.length >= 2 ? pipes[0] : existing[0] || 'Key points', 40, 'Key points');
      const itemSource = pipes.length >= 2 ? pipes.slice(1).join('; ') : rawTo || existing.slice(1).join('; ');
      const pts = splitListParts(itemSource, 28, 5);
      if (pts.length < 2) return null;
      return {
        template: 'list',
        title,
        items: pts.map((text, i) => ({ at: cueAt(scene, i, pts.length), icon: 'check', text })),
      };
    }
    case 'checklist': {
      const hasKicker = pipes.length >= 2;
      const kicker = hasKicker ? fit(pipes[0], 40) || undefined : undefined;
      const rawRows = (hasKicker ? pipes.slice(1).join('; ') : rawTo || existing.join('; '))
        .split(/[;•\n]/)
        .map((r) => r.trim())
        .filter((r) => r.length > 0)
        .slice(0, 5);
      if (rawRows.length < 2) return null;
      const rows = rawRows.map((entry, i) => {
        const [lhs, rhs] = entry.split(':').map((s) => s.trim());
        const label = fit(lhs, 18, 'Item');
        const value = fit(rhs, 14) || undefined;
        return { at: cueAt(scene, i, rawRows.length), label, ...(value ? { value } : {}) };
      });
      return { template: 'checklist', ...(kicker ? { kicker } : {}), rows };
    }
    case 'compare': {
      const header = pipes[0] || rawTo;
      const sides = header
        .split(/\s+(?:vs\.?|versus)\s+|\s*\/\s*/i)
        .map((s) => s.trim())
        .filter(Boolean);
      const left = fit(sides[0] || rawFrom, 14);
      const right = fit(sides[1] || (sides.length === 1 && rawFrom ? sides[0] : ''), 14);
      if (!left || !right || left === right) return null;
      const rowPts = pipes[1] ? splitListParts(pipes[1], 18, 3) : [];
      return {
        template: 'compare',
        left,
        right,
        winner: 'right',
        rows: rowPts.map((text, i) => ({ at: cueAt(scene, i, rowPts.length), text })),
      };
    }
    case 'statement': {
      const src = rawTo || existingCombined || existing.join('; ');
      const lines = splitListParts(src, 22, 4);
      if (lines.length < 1) return null;
      const strike = /^(strike|no|without|stop)$/i.test(rawFrom);
      return {
        template: 'statement',
        strike,
        lines: lines.map((text, i) => ({ at: cueAt(scene, i, lines.length), text })),
      };
    }
    case 'quote': {
      const src = rawTo || existingCombined || existing.join('; ');
      const lines = src
        .split(/[;\n|]/)
        .map((s) => fit(s, 60))
        .filter((s) => s.length > 0)
        .slice(0, 4);
      if (lines.length < 1) return null;
      const hl = fit(rawFrom, 24);
      return {
        template: 'quote',
        lines: lines.map((text, i) => ({ at: cueAt(scene, i, lines.length), text })),
        highlight: hl ? [hl] : [],
      };
    }
    case 'progress': {
      const title = fit(pipes[0] || existing[0], 32);
      if (!title) return null;
      const sub = fit(pipes[1], 36) || undefined;
      const doneTitle = fit(pipes[2], 32) || undefined;
      return {
        template: 'progress',
        title,
        ...(sub ? { sub } : {}),
        ...(doneTitle ? { doneTitle } : {}),
      };
    }
    case 'terminal': {
      const hasTitle = pipes.length >= 2;
      const title = hasTitle ? fit(pipes[0], 30) || undefined : undefined;
      const rawLines = (hasTitle ? pipes.slice(1).join('; ') : rawTo || existing.join('; '))
        .split(/[;\n]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .slice(0, 5);
      if (rawLines.length < 1) return null;
      const lines = rawLines.map((line, i) => {
        if (/^ok:\s*/i.test(line)) {
          return { at: cueAt(scene, i, rawLines.length), text: fit(line.replace(/^ok:\s*/i, ''), 48, 'ok'), kind: 'ok' as const };
        }
        if (/^out:\s*/i.test(line)) {
          return { at: cueAt(scene, i, rawLines.length), text: fit(line.replace(/^out:\s*/i, ''), 48, 'out'), kind: 'out' as const };
        }
        return { at: cueAt(scene, i, rawLines.length), text: fit(line, 48, '$ run'), kind: 'cmd' as const };
      });
      return { template: 'terminal', ...(title ? { title } : {}), lines };
    }
    case 'flow': {
      const rawSteps = (rawTo || existing.join(' -> '))
        .split(/\s*(?:->|→|=>|;|\|)\s*/)
        .map((s) => fit(s, 16))
        .filter((s) => s.length > 0)
        .slice(0, 4);
      if (rawSteps.length < 2) return null;
      return {
        template: 'flow',
        steps: rawSteps.map((text, i) => ({ at: cueAt(scene, i, rawSteps.length), icon: 'arrow-right', text })),
      };
    }
    case 'chart': {
      const hasTitle = pipes.length >= 2;
      const title = fit(hasTitle ? pipes[0] : existing[0] || 'Trend', 36, 'Trend');
      const rawPts = (hasTitle ? pipes.slice(1).join('; ') : rawTo)
        .split(/[;,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const points: { label: string; value: number }[] = [];
      let unit = '';
      for (const entry of rawPts) {
        const m = /^([^:=]+?)\s*[:=]\s*(.+)$/.exec(entry);
        if (!m?.[1] || !m[2]) continue;
        const parsedVal = parseCounterValue(m[2]);
        if (!parsedVal) continue;
        const label = fit(m[1], 10);
        if (!label) continue;
        if (!unit && (parsedVal.suffix || parsedVal.prefix)) {
          unit = fit(parsedVal.suffix || parsedVal.prefix, 6);
        }
        points.push({ label, value: parsedVal.value });
        if (points.length >= 8) break;
      }
      if (points.length < 2) return null;
      const kind = /\bline\b/i.test(rawFrom) ? ('line' as const) : ('bars' as const);
      return { template: 'chart', kind, title, unit, points };
    }
  }
}

function matchItemIndex<T>(items: readonly T[], query: string, textOf: (item: T) => string): number {
  const q = query.trim().toLowerCase();
  if (!q) return -1;
  if (q === 'last' || q === 'final') return items.length - 1;
  if (q === 'first' || q === '1st') return 0;
  if (q === 'second' || q === '2nd') return 1 < items.length ? 1 : -1;
  if (q === 'third' || q === '3rd') return 2 < items.length ? 2 : -1;
  if (q === 'fourth' || q === '4th') return 3 < items.length ? 3 : -1;
  const numMatch = /^(?:item\s+|#|row\s+|step\s+|line\s+|point\s+)?(\d+)$/.exec(q);
  if (numMatch?.[1]) {
    const idx = Number(numMatch[1]) - 1;
    return idx >= 0 && idx < items.length ? idx : -1;
  }
  return items.findIndex((it) => textOf(it).toLowerCase().includes(q));
}

function applyAddItem(scene: ReelScene, rawTo: string): ReelScene['content'] | null {
  const c = scene.content;
  const trimmed = rawTo.trim();
  if (!trimmed) return null;

  switch (c.template) {
    case 'list': {
      if (c.items.length >= 5) return null;
      const text = fit(trimmed, 28);
      if (!text) return null;
      const icon = c.items.at(-1)?.icon || 'check';
      return { ...c, items: [...c.items, { at: cueAt(scene, c.items.length, c.items.length + 1), icon, text }] };
    }
    case 'stack': {
      if (c.words.length >= 5) return null;
      const text = fit(trimmed, 18);
      if (!text) return null;
      return { ...c, words: [...c.words, { at: cueAt(scene, c.words.length, c.words.length + 1), text }] };
    }
    case 'checklist': {
      if (c.rows.length >= 5) return null;
      const [lhs, rhs] = trimmed.split(/[|:]/).map((s) => s.trim());
      const label = fit(lhs, 18);
      if (!label) return null;
      const value = fit(rhs, 14) || undefined;
      return {
        ...c,
        rows: [
          ...c.rows,
          { at: cueAt(scene, c.rows.length, c.rows.length + 1), label, ...(value ? { value } : {}) },
        ],
      };
    }
    case 'compare': {
      if (c.rows.length >= 3) return null;
      const text = fit(trimmed, 18);
      if (!text) return null;
      return { ...c, rows: [...c.rows, { at: cueAt(scene, c.rows.length, c.rows.length + 1), text }] };
    }
    case 'statement': {
      if (c.lines.length >= 4) return null;
      const text = fit(trimmed, 22);
      if (!text) return null;
      return { ...c, lines: [...c.lines, { at: cueAt(scene, c.lines.length, c.lines.length + 1), text }] };
    }
    case 'terminal': {
      if (c.lines.length >= 5) return null;
      const kind = /^ok:\s*/i.test(trimmed)
        ? ('ok' as const)
        : /^out:\s*/i.test(trimmed)
          ? ('out' as const)
          : ('cmd' as const);
      const text = fit(trimmed.replace(/^(ok|out):\s*/i, ''), 48);
      if (!text) return null;
      return { ...c, lines: [...c.lines, { at: cueAt(scene, c.lines.length, c.lines.length + 1), text, kind }] };
    }
    case 'flow': {
      if (c.steps.length >= 4) return null;
      const text = fit(trimmed, 16);
      if (!text) return null;
      const icon = c.steps.at(-1)?.icon || 'arrow-right';
      return { ...c, steps: [...c.steps, { at: cueAt(scene, c.steps.length, c.steps.length + 1), icon, text }] };
    }
    case 'quote': {
      if (c.lines.length >= 4) return null;
      const text = fit(trimmed, 60);
      if (!text) return null;
      return { ...c, lines: [...c.lines, { at: cueAt(scene, c.lines.length, c.lines.length + 1), text }] };
    }
    case 'image': {
      if (c.words.length >= 3) return null;
      const text = fit(trimmed, 24);
      if (!text) return null;
      return { ...c, words: [...c.words, { at: cueAt(scene, c.words.length, c.words.length + 1), text }] };
    }
    case 'chart': {
      if (c.points.length >= 8) return null;
      const m = /^([^:=|]+?)\s*[:=|]\s*(.+)$/.exec(trimmed);
      if (!m?.[1] || !m[2]) return null;
      const parsedVal = parseCounterValue(m[2]);
      const label = fit(m[1], 10);
      if (!parsedVal || !label) return null;
      return { ...c, points: [...c.points, { label, value: parsedVal.value }] };
    }
    default:
      return null;
  }
}

function applyRemoveItem(scene: ReelScene, query: string): ReelScene['content'] | null {
  const c = scene.content;
  if (!query.trim()) return null;

  switch (c.template) {
    case 'list': {
      if (c.items.length <= 2) return null;
      const idx = matchItemIndex(c.items, query, (x) => x.text);
      return idx >= 0 ? { ...c, items: c.items.filter((_, i) => i !== idx) } : null;
    }
    case 'stack': {
      if (c.words.length <= 2) return null;
      const idx = matchItemIndex(c.words, query, (x) => x.text);
      return idx >= 0 ? { ...c, words: c.words.filter((_, i) => i !== idx) } : null;
    }
    case 'checklist': {
      if (c.rows.length <= 2) return null;
      const idx = matchItemIndex(c.rows, query, (x) => `${x.label} ${x.value ?? ''}`);
      return idx >= 0 ? { ...c, rows: c.rows.filter((_, i) => i !== idx) } : null;
    }
    case 'compare': {
      if (c.rows.length <= 0) return null;
      const idx = matchItemIndex(c.rows, query, (x) => x.text);
      return idx >= 0 ? { ...c, rows: c.rows.filter((_, i) => i !== idx) } : null;
    }
    case 'statement': {
      if (c.lines.length <= 1) return null;
      const idx = matchItemIndex(c.lines, query, (x) => x.text);
      return idx >= 0 ? { ...c, lines: c.lines.filter((_, i) => i !== idx) } : null;
    }
    case 'terminal': {
      if (c.lines.length <= 1) return null;
      const idx = matchItemIndex(c.lines, query, (x) => x.text);
      return idx >= 0 ? { ...c, lines: c.lines.filter((_, i) => i !== idx) } : null;
    }
    case 'flow': {
      if (c.steps.length <= 2) return null;
      const idx = matchItemIndex(c.steps, query, (x) => x.text);
      return idx >= 0 ? { ...c, steps: c.steps.filter((_, i) => i !== idx) } : null;
    }
    case 'quote': {
      if (c.lines.length <= 1) return null;
      const idx = matchItemIndex(c.lines, query, (x) => x.text);
      return idx >= 0 ? { ...c, lines: c.lines.filter((_, i) => i !== idx) } : null;
    }
    case 'image': {
      if (c.words.length <= 0) return null;
      const idx = matchItemIndex(c.words, query, (x) => x.text);
      return idx >= 0 ? { ...c, words: c.words.filter((_, i) => i !== idx) } : null;
    }
    case 'chart': {
      if (c.points.length <= 2) return null;
      const idx = matchItemIndex(c.points, query, (x) => x.label);
      return idx >= 0 ? { ...c, points: c.points.filter((_, i) => i !== idx) } : null;
    }
    default:
      return null;
  }
}

function applyIconEdit(scene: ReelScene, rawIcon: string, rawFrom: string): ReelScene['content'] | null {
  const c = scene.content;
  const clearIcon = rawIcon.trim() === '' || /^(none|remove|off)$/i.test(rawIcon.trim());
  const resolved = clearIcon ? null : resolveLocalIcon(rawIcon);
  if (!clearIcon && !resolved) return null;

  switch (c.template) {
    case 'counter':
    case 'statement':
    case 'progress': {
      if (clearIcon) {
        if (!c.icon) return null;
        const copy = { ...c };
        delete copy.icon;
        return copy;
      }
      if (!resolved || c.icon === resolved) return null;
      return { ...c, icon: resolved };
    }
    case 'compare': {
      if (clearIcon) {
        const copy = { ...c };
        delete copy.leftIcon;
        delete copy.rightIcon;
        return copy;
      }
      if (!resolved) return null;
      if (/left/i.test(rawFrom)) return { ...c, leftIcon: resolved };
      return { ...c, rightIcon: resolved };
    }
    case 'list': {
      if (!resolved) return null;
      const idx = rawFrom ? matchItemIndex(c.items, rawFrom, (x) => x.text) : -1;
      const items = c.items.map((it, i) => (idx === -1 || i === idx ? { ...it, icon: resolved } : it));
      return { ...c, items };
    }
    case 'flow': {
      if (!resolved) return null;
      const idx = rawFrom ? matchItemIndex(c.steps, rawFrom, (x) => x.text) : -1;
      const steps = c.steps.map((st, i) => (idx === -1 || i === idx ? { ...st, icon: resolved } : st));
      return { ...c, steps };
    }
    default:
      return null;
  }
}

function applyStyleToggle(scene: ReelScene, rawTo: string): ReelScene['content'] | null {
  const c = scene.content;
  const v = rawTo.trim().toLowerCase();
  if (!v) return null;

  switch (c.template) {
    case 'chart': {
      if (/\bbar/.test(v) && c.kind !== 'bars') return { ...c, kind: 'bars' };
      if (/\bline/.test(v) && c.kind !== 'line') return { ...c, kind: 'line' };
      return null;
    }
    case 'compare': {
      if (/\b(swap|flip|reverse)\b/.test(v)) {
        const winner = c.winner === 'left' ? 'right' : c.winner === 'right' ? 'left' : 'none';
        return {
          ...c,
          left: c.right,
          right: c.left,
          winner,
          ...(c.rightIcon ? { leftIcon: c.rightIcon } : { leftIcon: undefined }),
          ...(c.leftIcon ? { rightIcon: c.leftIcon } : { rightIcon: undefined }),
          ...(c.rightMedia ? { leftMedia: c.rightMedia } : { leftMedia: undefined }),
          ...(c.leftMedia ? { rightMedia: c.leftMedia } : { rightMedia: undefined }),
        };
      }
      if (/\bleft\b/.test(v) && c.winner !== 'left') return { ...c, winner: 'left' };
      if (/\bright\b/.test(v) && c.winner !== 'right') return { ...c, winner: 'right' };
      if (/\b(none|tie|equal|neither)\b/.test(v) && c.winner !== 'none') return { ...c, winner: 'none' };
      return null;
    }
    case 'statement': {
      if (/\b(no[- ]?strike|unstrike|remove|off|clear)\b/.test(v) && c.strike) return { ...c, strike: false };
      if (/\b(strike|cross|slash|x)\b/.test(v) && !c.strike) return { ...c, strike: true };
      return null;
    }
    case 'browser':
    case 'website': {
      if (/\b(no[- ]?strike|unstrike|remove|off|clear)\b/.test(v) && c.strikeAt !== undefined) {
        const copy = { ...c };
        delete copy.strikeAt;
        return copy;
      }
      if (/\b(strike|cross|slash|red x)\b/.test(v) && c.strikeAt === undefined) {
        return { ...c, strikeAt: Math.round(scene.startMs + (scene.endMs - scene.startMs) * 0.5) };
      }
      return null;
    }
    case 'image': {
      if (/\b(bleed|full)\b/.test(v) && c.fit !== 'bleed') return { ...c, fit: 'bleed' };
      if (/\b(frame|card|boxed)\b/.test(v) && c.fit !== 'frame') return { ...c, fit: 'frame' };
      return null;
    }
    case 'clip': {
      if (/\b(screen-window|window|mac|browser)\b/.test(v) && c.fit !== 'screen-window')
        return { ...c, fit: 'screen-window' };
      if (/\b(cover|full|bleed)\b/.test(v) && c.fit !== 'cover') return { ...c, fit: 'cover' };
      if (/\bcard\b/.test(v) && c.fit !== 'card') return { ...c, fit: 'card' };
      if (/\b(mute|silent|off)\b/.test(v) && c.audioMode !== 'mute') return { ...c, audioMode: 'mute' };
      if (/\b(duck|quiet|soft)\b/.test(v) && c.audioMode !== 'duck') return { ...c, audioMode: 'duck' };
      if (/\b(solo|unmute|sound|audio)\b/.test(v) && c.audioMode !== 'solo') return { ...c, audioMode: 'solo' };
      return null;
    }
    case 'headline': {
      if (/^(none|clear|remove)$/.test(v)) {
        if (!c.accent) return null;
        const copy = { ...c };
        delete copy.accent;
        return copy;
      }
      // Never write CSS declarations or visual style words ("font-size: smaller", "make it coral") into accent!
      if (looksLikeVisualStyleSpec(rawTo)) return null;
      const accent = fit(rawTo, 40);
      // An accent only highlights words that actually appear in `c.title`; otherwise treat as style/miss.
      const titleLower = c.title.toLowerCase();
      const matchesTitle = accent
        .toLowerCase()
        .split(/\s+/)
        .some((w) => w.length > 0 && titleLower.includes(w));
      if (accent && matchesTitle && accent !== c.accent) return { ...c, accent };
      return null;
    }
    case 'quote': {
      if (looksLikeVisualStyleSpec(rawTo)) return null;
      const hl = fit(rawTo, 24);
      const quoteText = c.lines.map((l) => l.text).join(' ').toLowerCase();
      if (!hl || !quoteText.includes(hl.toLowerCase()) || c.highlight.includes(hl) || c.highlight.length >= 4) {
        return null;
      }
      return { ...c, highlight: [...c.highlight, hl] };
    }
    default:
      return null;
  }
}

export interface AppliedLocalReelNote {
  changed: boolean;
  escalate: boolean;
  scene: ReelScene;
  /** New hook title; null removes the hook band; undefined leaves it unchanged. */
  hook?: string | null;
  captions: { find: string; replace: string }[];
  message: string;
}

const CUSTOM_UNSUPPORTED_FIELDS = new Set<ReelNoteLocalField>(['add_item']);

const SAFE_ELEMENT_SELECTOR_RE = /^#mp-scene(?:\s*>\s*[a-z][a-z0-9-]*:nth-child\(\d+\)){1,12}$/i;
const SAFE_BUILTIN_SELECTOR_RE = /^(?:\s*>\s*[a-z][a-z0-9-]*:nth-child\(\d+\)){1,10}$/i;

const NOTE_WANTS_TEMPLATE_SWAP_RE =
  /^(?:headline|title\s+card|counter|punch|punchline|cta|list|checklist|compare|comparison|statement|quote|progress|terminal|chart|bar\s+chart|line\s+chart|flow|flowchart)$|\b(swap|convert|turn\s+(?:this|it)\s+into|switch\s+(?:this|it)?\s*to|change\s+(?:this|it)?\s*(?:into|to\s+a)|make\s+(?:this|it)\s+(?:a|an)\s+(?:headline|title\s+card|counter|punch|punchline|cta|list|checklist|compare|comparison|statement|quote|progress|terminal|chart|bar\s+chart|line\s+chart|flow|flowchart)|use\s+(?:a|the)?\s*(?:headline|counter|punch|punchline|cta|list|checklist|compare|statement|quote|progress|terminal|chart|flow)(?:\s+template)?)\b/i;

const NOTE_WANTS_BG_RE =
  /\b(dark|darker|black|night|light|lighter|white|bright|cream|warm|bg|background|mode)\b/i;

const NOTE_WANTS_LAYOUT_RE =
  /\b(layout|split|card|pip|picture\s+in\s+picture|full\s*screen|fullscreen|\bfull\b|speaker|just\s+(?:show\s+)?me|only\s+me|no\s+graphic)\b/i;

/** Generic/deictic/part nouns that Nano may emit in `from`/`to` when removing a circled visual element. */
const NON_LITERAL_REMOVE_TARGETS = new Set([
  'speaker',
  'element',
  'symbol',
  'icon',
  'emoji',
  'glyph',
  'emblem',
  'mark',
  'shape',
  'badge',
  'pill',
  'box',
  'image',
  'picture',
  'photo',
  'logo',
  'arrow',
  'line',
  'dot',
  'circle',
  'star',
  'check',
  'checkmark',
  'object',
  'item',
  'part',
  'thing',
  'visual',
  'illustration',
  'drawing',
  'sketch',
  'this',
  'it',
  'that',
  'here',
  'this symbol',
  'this icon',
  'this emoji',
  'this badge',
  'this element',
  'this shape',
  'this image',
  'this box',
  'this part',
  'this thing',
  'the symbol',
  'the icon',
  'the emoji',
  'the badge',
  'the element',
  'the shape',
  'the image',
]);

const ICON_SYNONYM_RE = /\b(icon|symbol|emoji|glyph|emblem)\b/i;

const SAFE_CSS_PROPS = new Set([
  'color',
  'fill',
  'stroke',
  'background',
  'background-color',
  'opacity',
  'transform',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-transform',
  'text-decoration',
  'text-align',
  'border',
  'border-color',
  'border-width',
  'border-radius',
  'box-shadow',
  'filter',
  'padding',
  'visibility',
  'display',
  'scale',
  'rotate',
]);

const COLOR_KEYWORDS: Readonly<Record<string, string>> = {
  red: '#ef4444',
  crimson: '#dc2626',
  coral: '#ff6a3d',
  orange: '#f97316',
  amber: '#f59e0b',
  gold: '#eab308',
  yellow: '#facc15',
  lime: '#84cc16',
  green: '#22c55e',
  emerald: '#10b981',
  mint: '#34d399',
  teal: '#14b8a6',
  cyan: '#06b6d4',
  sky: '#38bdf8',
  blue: '#3b82f6',
  navy: '#1e3a8a',
  indigo: '#6366f1',
  purple: '#a855f7',
  violet: '#8b5cf6',
  magenta: '#d946ef',
  pink: '#ec4899',
  rose: '#f43f5e',
  white: '#ffffff',
  cream: '#f5f0e6',
  black: '#0b0b0c',
  gray: '#9ca3af',
  grey: '#9ca3af',
  silver: '#cbd5e1',
};

const EXTRA_CSS_PROPS = new Set([
  'font-family',
  'line-height',
  'margin',
  'margin-top',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'width',
  'height',
  'top',
  'left',
  'right',
  'bottom',
  'z-index',
  'text-shadow',
  'position',
  'gap',
  'align-items',
  'justify-content',
]);

const INLINE_HTML_TAGS = new Set(['span', 'em', 'strong', 'a', 'small', 'mark', 'b', 'i']);

const NOTE_WANTS_LITERAL_TEXT_RE =
  /\b(say|says|read|reads|write|rewrite|change\s+(?:the\s+)?(?:text|word|words|headline|title|kicker|label|sub|subtitle|tag|hook)\s+to|replace\s+.+\s+with|rename)\b|["“][^"”]+["”]/i;

/** True when `raw` contains at least one explicit CSS `property: value` declaration (never matches `"Step 1: Go"` or `"3:00 PM"`). */
function looksLikeCssDeclarations(raw: string): boolean {
  const segments = raw
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return false;
  return segments.some((seg) => {
    const colon = seg.indexOf(':');
    if (colon <= 0) return false;
    const prop = seg.slice(0, colon).trim().toLowerCase();
    const val = seg.slice(colon + 1).trim();
    if (!val) return false;
    return SAFE_CSS_PROPS.has(prop) || EXTRA_CSS_PROPS.has(prop);
  });
}

function isMisroutedStyleEdit(
  field: ReelNoteLocalField | undefined,
  to: string,
  noteText: string | undefined,
): boolean {
  if (!to) return false;
  if (
    field !== 'title' &&
    field !== 'kicker' &&
    field !== 'sub' &&
    field !== 'replace' &&
    field !== 'tag' &&
    field !== 'hook' &&
    field !== 'swap' &&
    field !== 'add_item'
  ) {
    return false;
  }
  if (looksLikeCssDeclarations(to)) return true;
  if (noteText && !NOTE_WANTS_LITERAL_TEXT_RE.test(noteText) && looksLikeVisualStyleSpec(to)) {
    return true;
  }
  return false;
}

function normalizeFontWeight(val: string): string {
  const vl = val.trim().toLowerCase();
  if (vl === 'normal' || vl === 'regular') return '400';
  if (vl === 'lighter' || vl === 'light' || vl === 'thin') return '300';
  if (vl === 'bold' || vl === 'bolder') return '800';
  return val.trim();
}

/** Converts relative `font-size` values (`smaller`, `80%`, `0.8em`) to a safe visual scale so they never collapse relative to a 16px parent. */
function parseFontSizeOverride(val: string): { transform?: string; fontSize?: string } | null {
  const vl = val.trim().toLowerCase();
  if (vl === 'smaller' || vl === 'small' || vl === 'x-small' || vl === 'xx-small') {
    return { transform: 'scale(0.8)' };
  }
  if (vl === 'larger' || vl === 'large' || vl === 'x-large' || vl === 'xx-large') {
    return { transform: 'scale(1.2)' };
  }
  const pct = /^(\d+(?:\.\d+)?)%$/.exec(vl);
  if (pct?.[1]) {
    const n = Number(pct[1]) / 100;
    if (Number.isFinite(n) && n > 0) {
      return { transform: `scale(${Math.min(2, Math.max(0.4, n)).toFixed(2)})` };
    }
  }
  const em = /^(\d+(?:\.\d+)?)em$/.exec(vl);
  if (em?.[1]) {
    const n = Number(em[1]);
    if (Number.isFinite(n) && n > 0) {
      return { transform: `scale(${Math.min(2, Math.max(0.4, n)).toFixed(2)})` };
    }
  }
  if (/^\d+(?:\.\d+)?(?:px|rem)$/.test(vl)) {
    return { fontSize: val.trim() };
  }
  return null;
}

const COLOR_WORD_RE = new RegExp(`\\b(?:${Object.keys(COLOR_KEYWORDS).join('|')})\\b`, 'i');

function looksLikeVisualStyleSpec(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s) return false;
  if (looksLikeCssDeclarations(raw)) return true;
  if (/\b(scale|translate[xy]?|rotate|rgb|rgba|hsl)\s*\(/i.test(s)) return true;
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return true;
  if (
    /\b(smaller|bigger|larger|huge|tiny|bold|not bold|unbold|normal weight|regular weight|lighter|thin|italic|uppercase|lowercase|move up|move down|move left|move right|glow|shadow|faded|subtle|dim|no border|borderless|rounded|pill|invert|flip|font-size|font-weight|opacity|transform)\b/.test(
      s,
    )
  ) {
    return true;
  }
  return COLOR_WORD_RE.test(s);
}

/** Surgically hides a single circled element inside a built-in scene via its relative graphic selector. */
export function applyBuiltInElementHide(scene: ReelScene, selector: string): ReelScene | null {
  if (scene.content.template === 'custom') return null;
  const safeId = scene.id.replace(/[^a-zA-Z0-9_-]/g, '');
  const sel = selector.trim();
  if (!safeId || !SAFE_BUILTIN_SELECTOR_RE.test(sel)) return null;
  const rule = `[data-reel-scene="${safeId}"] [data-reel-part="graphic"] ${sel} { display: none !important; visibility: hidden !important; opacity: 0 !important; }`;
  const nextCss = `${(scene.css ?? '').trimEnd()}\n${rule}`.trim();
  if (nextCss.length > 2000) return null;
  return { ...scene, css: nextCss };
}

/**
 * Compiles safe visual CSS overrides for built-in reel templates (`headline`, `counter`, `punch`,
 * `list`, `quote`, `statement`, etc.) scoped strictly to `[data-reel-scene="<id>"] [data-reel-part="graphic"]`
 * (or to one specific circled child element inside it when `target` provides a safe relative selector).
 */
export function applyBuiltInSceneStyle(
  scene: ReelScene,
  rawSpec: string,
  target?: CircledElementInfo | undefined,
): ReelScene | null {
  const spec = rawSpec.trim();
  if (!spec || scene.content.template === 'custom') return null;
  const safeId = scene.id.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) return null;
  const relSel = target?.selector?.trim() ?? '';
  const hasSpecific = SAFE_BUILTIN_SELECTOR_RE.test(relSel);
  const leafTag = hasSpecific
    ? /([a-z][a-z0-9-]*):nth-child\(\d+\)$/i.exec(relSel)?.[1]?.toLowerCase()
    : undefined;
  const isInlineTag = Boolean(leafTag && INLINE_HTML_TAGS.has(leafTag));
  const isSvgTarget = target?.kind === 'icon' || target?.kind === 'svg';

  const boxDecls: string[] = [];
  const textDecls: string[] = [];
  const transforms: string[] = [];
  let recolor: string | null = null;

  const segments = spec.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const colon = seg.indexOf(':');
    if (colon <= 0) continue;
    const prop = seg.slice(0, colon).trim().toLowerCase();
    const val = seg.slice(colon + 1).replace(/!important/gi, '').trim();
    if (!SAFE_CSS_PROPS.has(prop) || !isSafeCssValue(val)) continue;
    if (prop === 'font-size') {
      const parsed = parseFontSizeOverride(val);
      if (parsed?.transform) transforms.push(parsed.transform);
      else if (parsed?.fontSize) textDecls.push(`font-size: ${parsed.fontSize} !important;`);
      continue;
    }
    if (prop === 'scale') {
      transforms.push(`scale(${val})`);
      continue;
    }
    if (prop === 'rotate') {
      transforms.push(`rotate(${val})`);
      continue;
    }
    if (prop === 'transform') {
      transforms.push(val);
      continue;
    }
    if (prop === 'font-weight' || prop === 'font-style' || prop === 'text-transform' || prop === 'letter-spacing' || prop === 'text-decoration' || prop === 'color') {
      const normalized = prop === 'font-weight' ? normalizeFontWeight(val) : val;
      if (prop === 'color') recolor ??= normalized;
      textDecls.push(`${prop}: ${normalized} !important;`);
      continue;
    }
    if (prop === 'fill' || prop === 'stroke') {
      recolor ??= val;
      continue;
    }
    if (prop === 'opacity' || prop === 'filter' || prop === 'background' || prop === 'background-color' || prop === 'border' || prop === 'border-radius' || prop === 'box-shadow') {
      boxDecls.push(`${prop}: ${val} !important;`);
    }
  }

  // Also parse plain-English style phrases ("make it smaller and not bold", "make it coral").
  const lower = spec.toLowerCase();
  if (boxDecls.length === 0 && textDecls.length === 0 && transforms.length === 0 && !recolor) {
    if (/\b(huge|much bigger|way bigger)\b/.test(lower)) transforms.push('scale(1.35)');
    else if (/\b(bigger|larger|enlarge|scale up|grow)\b/.test(lower)) transforms.push('scale(1.2)');
    else if (/\b(tiny|much smaller|way smaller)\b/.test(lower)) transforms.push('scale(0.65)');
    else if (/\b(smaller|shrink|scale down|compact)\b/.test(lower)) transforms.push('scale(0.8)');

    if (/\b(move|shift|nudge|push)\s+(it\s+)?up\b|\bhigher\b/.test(lower)) transforms.push('translateY(-28px)');
    if (/\b(move|shift|nudge|push)\s+(it\s+)?down\b|\blower\b/.test(lower)) transforms.push('translateY(28px)');
    if (/\b(move|shift|nudge|push)\s+(it\s+)?left\b/.test(lower)) transforms.push('translateX(-28px)');
    if (/\b(move|shift|nudge|push)\s+(it\s+)?right\b/.test(lower)) transforms.push('translateX(28px)');
    if (/\b(tilt|rotate|angle)\b/.test(lower)) {
      const deg = /(-?\d+)\s*deg/i.exec(lower)?.[1] ?? '-6';
      transforms.push(`rotate(${deg}deg)`);
    }
    if (/\b(not bold|unbold|normal weight|regular weight|less bold|remove bold|thin|lighter weight)\b/.test(lower)) {
      textDecls.push('font-weight: 400 !important;');
    } else if (/\b(bold|bolder|heavy weight|heavy font|thicker)\b/.test(lower)) {
      textDecls.push('font-weight: 800 !important;');
    }
    if (/\b(not italic|no italic)\b/.test(lower)) textDecls.push('font-style: normal !important;');
    else if (/\bitalic\b/.test(lower)) textDecls.push('font-style: italic !important;');
    if (/\b(uppercase|all caps|caps)\b/.test(lower)) textDecls.push('text-transform: uppercase !important;');
    if (/\blowercase\b/.test(lower)) textDecls.push('text-transform: lowercase !important;');
    if (/\b(subtle|dim|fade|faded|transparent|muted)\b/.test(lower)) boxDecls.push('opacity: 0.5 !important;');
    if (/\b(glow|neon glow)\b/.test(lower)) boxDecls.push('filter: drop-shadow(0 0 14px currentColor) !important;');
    else if (/\b(shadow|drop shadow)\b/.test(lower)) boxDecls.push('filter: drop-shadow(0 8px 18px rgba(0,0,0,0.35)) !important;');

    const hexMatch = /#[0-9a-f]{3,8}\b/i.exec(spec)?.[0];
    const namedColor = Object.entries(COLOR_KEYWORDS).find(([name]) =>
      new RegExp(`\\b${name}\\b`, 'i').test(lower),
    )?.[1];
    const pickedColor = hexMatch ?? namedColor;
    if (pickedColor) {
      recolor = pickedColor;
      textDecls.push(`color: ${pickedColor} !important;`);
    }
  }

  if (transforms.length > 0) {
    boxDecls.push(`transform: ${transforms.join(' ')} !important;`);
    boxDecls.push('transform-origin: center center !important;');
    if (isSvgTarget) boxDecls.push('transform-box: fill-box !important;');
    else if (isInlineTag) boxDecls.push('display: inline-block !important;');
  }
  if (boxDecls.length === 0 && textDecls.length === 0 && !recolor) return null;

  const rootSel = `[data-reel-scene="${safeId}"] [data-reel-part="graphic"]`;
  const targetSel = hasSpecific ? `${rootSel} ${relSel}` : rootSel;
  const rules: string[] = [];
  if (boxDecls.length > 0) {
    rules.push(`${hasSpecific ? targetSel : `${rootSel} > *`} { ${boxDecls.join(' ')} }`);
  }
  if (textDecls.length > 0) {
    rules.push(`${targetSel}, ${targetSel} * { ${textDecls.join(' ')} }`);
  }
  if (recolor) {
    const svgScope = hasSpecific ? targetSel : `${rootSel} svg`;
    rules.push(
      `${svgScope} [stroke]:not([stroke="none"]) { stroke: ${recolor} !important; }`,
      `${svgScope} [fill]:not([fill="none"]) { fill: ${recolor} !important; }`,
    );
  }
  const nextCss = `${(scene.css ?? '').trimEnd()}\n${rules.join('\n')}`.trim();
  if (nextCss.length > 2000) return null;
  return { ...scene, css: nextCss };
}

function isSafeCssValue(val: string): boolean {
  if (!val || val.length > 140) return false;
  if (/[{};<>]|url\s*\(|@import|expression\s*\(|javascript:|behavior:/i.test(val)) return false;
  return true;
}

function appendCustomCssRule(
  content: Extract<ReelScene['content'], { template: 'custom' }>,
  rule: string,
): Extract<ReelScene['content'], { template: 'custom' }> | null {
  const nextCss = `${content.css.trimEnd()}\n${rule}`.trim();
  if (nextCss.length > 12_000) return null;
  return { ...content, css: nextCss };
}

/** Surgically hides any circled DOM/SVG element in a custom scene via its exact `#mp-scene` selector. */
export function applyCustomElementHide(
  content: Extract<ReelScene['content'], { template: 'custom' }>,
  selector: string,
): Extract<ReelScene['content'], { template: 'custom' }> | null {
  const sel = selector.trim();
  if (!SAFE_ELEMENT_SELECTOR_RE.test(sel)) return null;
  const rule = `${sel} { display: none !important; visibility: hidden !important; opacity: 0 !important; }`;
  return appendCustomCssRule(content, rule);
}

/**
 * Compiles Gemini Nano's `field: "style"` output (either safe CSS declarations like
 * `color:#FF6A3D; transform:scale(1.3)` or natural style keywords like `gold, bigger, move up`)
 * into a strictly sanitized CSS rule targeting the circled element (or `#mp-scene` when broad).
 */
export function applyCustomElementStyle(
  content: Extract<ReelScene['content'], { template: 'custom' }>,
  rawSpec: string,
  target?: CircledElementInfo | undefined,
): Extract<ReelScene['content'], { template: 'custom' }> | null {
  const spec = rawSpec.trim();
  if (!spec) return null;
  const sel = target?.selector?.trim() ?? '';
  const hasElem = SAFE_ELEMENT_SELECTOR_RE.test(sel);
  const scope = hasElem ? sel : '#mp-scene';
  const isSvg = target?.kind === 'icon' || target?.kind === 'svg';
  const leafTag = hasElem ? /([a-z][a-z0-9-]*):nth-child\(\d+\)$/i.exec(sel)?.[1]?.toLowerCase() : undefined;
  const isInlineTag = Boolean(leafTag && INLINE_HTML_TAGS.has(leafTag));

  const boxDecls: string[] = [];
  const textDecls: string[] = [];
  const transforms: string[] = [];
  let recolor: string | null = null;

  // 1. Parse explicit CSS `prop: value` declarations from Nano.
  const segments = spec.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const colon = seg.indexOf(':');
    if (colon <= 0) continue;
    const prop = seg.slice(0, colon).trim().toLowerCase();
    const val = seg.slice(colon + 1).replace(/!important/gi, '').trim();
    if (!SAFE_CSS_PROPS.has(prop) || !isSafeCssValue(val)) continue;
    if (prop === 'font-size') {
      const parsed = parseFontSizeOverride(val);
      if (parsed?.transform) transforms.push(parsed.transform);
      else if (parsed?.fontSize) textDecls.push(`font-size: ${parsed.fontSize} !important;`);
      continue;
    }
    if (prop === 'scale') {
      transforms.push(`scale(${val})`);
      continue;
    }
    if (prop === 'rotate') {
      transforms.push(`rotate(${val})`);
      continue;
    }
    if (prop === 'transform') {
      transforms.push(val);
      continue;
    }
    if (prop === 'font-weight' || prop === 'font-style' || prop === 'text-transform' || prop === 'letter-spacing' || prop === 'text-decoration' || prop === 'color') {
      const normalized = prop === 'font-weight' ? normalizeFontWeight(val) : val;
      if (prop === 'color') recolor ??= normalized;
      textDecls.push(`${prop}: ${normalized} !important;`);
      continue;
    }
    if (prop === 'fill' || prop === 'stroke') {
      recolor ??= val;
      boxDecls.push(`${prop}: ${val} !important;`);
      continue;
    }
    boxDecls.push(`${prop}: ${val} !important;`);
  }

  // 2. Also understand natural keywords (when Nano or a direct note uses plain English style terms).
  const lower = spec.toLowerCase();
  if (boxDecls.length === 0 && textDecls.length === 0 && transforms.length === 0) {
    if (/\b(hide|hidden|invisible|remove)\b/.test(lower) && hasElem) {
      return applyCustomElementHide(content, sel);
    }
    if (/\b(huge|much bigger|way bigger)\b/.test(lower)) transforms.push('scale(1.45)');
    else if (/\b(bigger|larger|enlarge|scale up|grow|increase size)\b/.test(lower)) transforms.push('scale(1.25)');
    else if (/\b(tiny|much smaller|way smaller)\b/.test(lower)) transforms.push('scale(0.65)');
    else if (/\b(smaller|shrink|scale down|decrease size|compact)\b/.test(lower)) transforms.push('scale(0.8)');

    if (/\b(move|shift|nudge|push)\s+(it\s+)?up\b|\bhigher\b/.test(lower)) transforms.push('translateY(-28px)');
    if (/\b(move|shift|nudge|push)\s+(it\s+)?down\b|\blower\b/.test(lower)) transforms.push('translateY(28px)');
    if (/\b(move|shift|nudge|push)\s+(it\s+)?left\b/.test(lower)) transforms.push('translateX(-28px)');
    if (/\b(move|shift|nudge|push)\s+(it\s+)?right\b/.test(lower)) transforms.push('translateX(28px)');
    if (/\b(tilt|rotate|angle)\b/.test(lower)) {
      const deg = /(-?\d+)\s*deg/i.exec(lower)?.[1] ?? '-6';
      transforms.push(`rotate(${deg}deg)`);
    }
    if (/\bflip\b/.test(lower)) transforms.push('scaleX(-1)');

    if (/\b(not bold|unbold|normal weight|regular weight|less bold|remove bold|thin|lighter weight)\b/.test(lower)) {
      textDecls.push('font-weight: 400 !important;');
    } else if (/\b(bold|bolder|heavy weight|heavy font|thicker)\b/.test(lower)) {
      textDecls.push('font-weight: 800 !important;');
    }
    if (/\b(not italic|no italic)\b/.test(lower)) textDecls.push('font-style: normal !important;');
    else if (/\bitalic\b/.test(lower)) textDecls.push('font-style: italic !important;');
    if (/\b(uppercase|all caps|caps)\b/.test(lower)) textDecls.push('text-transform: uppercase !important;');
    if (/\blowercase\b/.test(lower)) textDecls.push('text-transform: lowercase !important;');
    if (/\b(no border|remove border|borderless|hide border)\b/.test(lower)) boxDecls.push('border: none !important;');
    if (/\b(pill|fully rounded)\b/.test(lower)) boxDecls.push('border-radius: 9999px !important;');
    else if (/\brounded\b/.test(lower)) boxDecls.push('border-radius: 16px !important;');
    if (/\b(subtle|dim|fade|faded|transparent|translucent|muted)\b/.test(lower)) boxDecls.push('opacity: 0.45 !important;');
    if (/\b(glow|neon glow)\b/.test(lower)) {
      boxDecls.push('filter: drop-shadow(0 0 14px currentColor) !important;');
    } else if (/\b(shadow|drop shadow)\b/.test(lower)) {
      boxDecls.push('filter: drop-shadow(0 8px 18px rgba(0,0,0,0.35)) !important;');
    }
    if (/\binvert\b/.test(lower)) boxDecls.push('filter: invert(1) !important;');

    const hexMatch = /#[0-9a-f]{3,8}\b/i.exec(spec)?.[0];
    const namedColor = Object.entries(COLOR_KEYWORDS).find(([name]) =>
      new RegExp(`\\b${name}\\b`, 'i').test(lower),
    )?.[1];
    const pickedColor = hexMatch ?? namedColor;
    if (pickedColor) {
      if (/\b(bg|background|fill box|backdrop)\b/.test(lower)) {
        boxDecls.push(`background-color: ${pickedColor} !important;`);
      } else {
        recolor = pickedColor;
        textDecls.push(`color: ${pickedColor} !important;`);
      }
    }
  }

  if (transforms.length > 0) {
    boxDecls.push(`transform: ${transforms.join(' ')} !important;`);
    boxDecls.push('transform-origin: center center !important;');
    if (isSvg) {
      boxDecls.push('transform-box: fill-box !important;');
    } else if (isInlineTag) {
      boxDecls.push('display: inline-block !important;');
    }
  }

  if (boxDecls.length === 0 && textDecls.length === 0) return null;

  const rules: string[] = [];
  if (boxDecls.length > 0) {
    const boxScope = hasElem ? scope : `${scope} > *`;
    rules.push(`${boxScope} { ${boxDecls.join(' ')} }`);
  }
  if (textDecls.length > 0) {
    rules.push(`${scope}, ${scope} * { ${textDecls.join(' ')} }`);
  }
  if (recolor && (isSvg || !hasElem)) {
    rules.push(
      `${scope} [stroke]:not([stroke="none"]) { stroke: ${recolor} !important; }`,
      `${scope} [fill]:not([fill="none"]) { fill: ${recolor} !important; }`,
    );
  }
  return appendCustomCssRule(content, rules.join('\n'));
}

const WHOLE_GRAPHIC_TARGETS = new Set([
  '',
  'graphic',
  'all',
  'scene',
  'card',
  'overlay',
  'everything',
  'whole',
  'whole graphic',
  'entire graphic',
  'this graphic',
  'the graphic',
]);

const GENERIC_HEADLINE_RE = /^(headline|title|heading|header|main\s+title|main\s+text|label)$/i;
const GENERIC_STAT_RE = /^(stat|number|metric|value|counter|figure|percent|percentage)$/i;

const TITLE_MAX_BY_TEMPLATE: Readonly<Record<string, number>> = {
  headline: 60,
  counter: 36,
  punch: 28,
  cta: 16,
  list: 40,
  progress: 40,
  terminal: 40,
  chart: 40,
  flow: 40,
  logo: 40,
  browser: 40,
  custom: 60,
};

function splitReplacementPairs(rawFrom: string, rawTo: string): [string, string][] {
  if (rawFrom.includes('||') || rawTo.includes('||')) {
    const fParts = rawFrom.split(/\s*\|\|\s*/).map((s) => s.trim());
    const tParts = rawTo.split(/\s*\|\|\s*/).map((s) => s.trim());
    const n = Math.min(fParts.length, tParts.length);
    const out: [string, string][] = [];
    for (let i = 0; i < n; i++) {
      if (fParts[i]) out.push([fParts[i]!, tParts[i] ?? '']);
    }
    if (out.length > 0) return out;
  }
  if (rawFrom.includes('|') && rawTo.includes('|')) {
    const fParts = rawFrom.split(/\s*\|\s*/).map((s) => s.trim());
    const tParts = rawTo.split(/\s*\|\s*/).map((s) => s.trim());
    if (fParts.length >= 2 && fParts.length === tParts.length) {
      return fParts.map((f, i) => [f, tParts[i] ?? ''] as [string, string]).filter(([f]) => f.length > 0);
    }
  }
  return rawFrom ? [[rawFrom, rawTo]] : [];
}

function firstHeadingInHtml(html: string): string | null {
  const m = /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(html);
  if (!m?.[1]) return null;
  const text = stripTagsToText(m[1]);
  return text || null;
}

function firstNumericVisibleText(texts: readonly string[]): string | null {
  return texts.find((t) => /\d/.test(t)) ?? null;
}

function replaceFirstNumberInObject(
  obj: unknown,
  to: string,
  depth = 0,
): { next: unknown; hit: boolean } {
  if (depth > 4) return { next: obj, hit: false };
  const numTokenRe = /[+-]?[$€£]?\d[\d.,]*\s*(?:%|ms|s|x|k|m|b|\+)?/i;
  if (typeof obj === 'string') {
    if (!numTokenRe.test(obj)) return { next: obj, hit: false };
    return { next: obj.replace(numTokenRe, to).replace(/\s{2,}/g, ' ').trim(), hit: true };
  }
  if (Array.isArray(obj)) {
    let hit = false;
    const next = obj.map((item) => {
      if (hit) return item;
      const r = replaceFirstNumberInObject(item, to, depth + 1);
      if (r.hit) hit = true;
      return r.next;
    });
    return { next, hit };
  }
  if (obj && typeof obj === 'object') {
    let hit = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SKIP_KEYS.has(k) || hit) {
        out[k] = v;
        continue;
      }
      const r = replaceFirstNumberInObject(v, to, depth + 1);
      if (r.hit) hit = true;
      out[k] = r.next;
    }
    return { next: out, hit };
  }
  return { next: obj, hit: false };
}

function applyCounterValuePatch(
  content: Record<string, unknown>,
  rawTo: string,
): { next: Record<string, unknown>; changed: boolean } {
  const parsedVal = parseCounterValue(rawTo);
  if (!parsedVal) return { next: content, changed: false };
  const next: Record<string, unknown> = {
    ...content,
    value: parsedVal.value,
    decimals: Number.isInteger(parsedVal.value) ? 0 : 1,
  };
  if (parsedVal.prefix !== undefined) {
    next.prefix = parsedVal.prefix;
    if (parsedVal.suffix === undefined) next.suffix = '';
  }
  if (parsedVal.suffix !== undefined) {
    next.suffix = parsedVal.suffix;
    if (parsedVal.prefix === undefined) next.prefix = '';
  }
  const changed =
    next.value !== content.value ||
    next.prefix !== content.prefix ||
    next.suffix !== content.suffix ||
    next.decimals !== content.decimals;
  return { next, changed };
}

function applyCustomTextEdit(
  content: Extract<ReelScene['content'], { template: 'custom' }>,
  field: ReelNoteLocalField,
  from: string,
  to: string,
  circledTexts: readonly string[] | undefined,
): { next: Record<string, unknown>; changed: boolean } {
  let html = content.html;
  let script = content.script;
  let title = content.title;
  let changed = false;

  const visibleTexts = extractCustomHtmlTexts(html, script);

  const patchOne = (rawTarget: string, replacement: string): boolean => {
    const target = rawTarget.trim();
    if (!target) return false;
    let resolved = target;
    if (GENERIC_HEADLINE_RE.test(target)) {
      resolved =
        firstHeadingInHtml(html) ??
        circledTexts?.find((t) => !/\d/.test(t)) ??
        visibleTexts[0] ??
        title;
    } else if (GENERIC_STAT_RE.test(target)) {
      resolved =
        (circledTexts ? firstNumericVisibleText(circledTexts) : null) ??
        firstNumericVisibleText(visibleTexts) ??
        target;
    }

    // Numbers the script draws (count-ups) live in the script, not in the HTML's first frame.
    const numeric = /\d/.test(resolved) && parseCounterValue(replacement) !== null;
    if (numeric) {
      const rNum = replaceNumberInScript(script, resolved, replacement);
      if (rNum.hit && rNum.next.length <= 24_000) {
        script = rNum.next;
        return true;
      }
    }
    const rHtml = replaceTextInHtml(html, resolved, replacement, script);
    // Editing a placeholder the script overwrites every frame would change nothing on screen.
    if (rHtml.hit && numeric && scriptDrivesText(html, script, resolved)) return false;
    if (rHtml.hit && rHtml.next.length <= 24_000) {
      html = rHtml.next;
      if (title.toLowerCase() === resolved.toLowerCase() && replacement.trim()) {
        title = fit(replacement, 60, title);
      }
      return true;
    }
    const rScript = replaceTextInScriptStrings(script, resolved, replacement);
    if (rScript.hit && rScript.next.length <= 24_000) {
      script = rScript.next;
      if (title.toLowerCase() === resolved.toLowerCase() && replacement.trim()) {
        title = fit(replacement, 60, title);
      }
      return true;
    }
    return false;
  };

  if (field === 'replace') {
    const pairs = splitReplacementPairs(from, to);
    let applied = 0;
    for (const [f, t] of pairs) {
      if (patchOne(f, t)) applied += 1;
    }
    // Every pair or none: a note that half-lands while saying "Updated" is worse than an escalation.
    if (pairs.length === 0 || applied < pairs.length) {
      return { next: { ...content }, changed: false };
    }
    changed = true;
  } else if (field === 'title' && to) {
    const target = from || firstHeadingInHtml(html) || circledTexts?.[0] || visibleTexts[0] || '';
    if (target && patchOne(target, to)) {
      title = fit(to, 60, title);
      changed = true;
    }
  } else if ((field === 'kicker' || field === 'sub') && to !== undefined) {
    const target = from || circledTexts?.[0] || visibleTexts[1] || '';
    if (target) {
      if (to === '') {
        const hidden = hideElementInHtml(html, target);
        if (hidden.hit && hidden.next.length <= 24_000) {
          html = hidden.next;
          changed = true;
        }
      } else if (patchOne(target, to)) {
        changed = true;
      }
    }
  } else if (field === 'value' && to) {
    const target =
      from ||
      (circledTexts ? firstNumericVisibleText(circledTexts) : null) ||
      firstNumericVisibleText(visibleTexts) ||
      '';
    if (target && patchOne(target, to)) {
      changed = true;
    }
  } else if (field === 'remove_item') {
    const rawTargets = (from || to || circledTexts?.[0] || '')
      .split(/\s*\|\|\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const t of rawTargets) {
      const hidden = hideElementInHtml(html, t);
      if (hidden.hit && hidden.next.length <= 24_000) {
        html = hidden.next;
        changed = true;
      }
    }
  }

  return {
    next: { ...content, title, html, script },
    changed,
  };
}

const normText = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();

/** The note names the whole graphic ("remove the graphic", "delete everything"). */
const EXPLICIT_WHOLE_RE =
  /\b(whole|entire|everything|all of it|graphic|overlay|scene|card|panel|animation|chart|counter)\b/i;

/**
 * True when the circled texts cover every visible text of the scene (the user circled the whole
 * graphic), false when they are a strict part of it (one badge, a kicker, a bullet).
 */
export function circledCoversScene(scene: ReelScene, circled: readonly string[]): boolean {
  const c = circled.map(normText).filter(Boolean);
  if (c.length === 0) return true;
  const texts = extractSceneTexts(scene.content)
    .map(normText)
    .filter((t) => t.length > 1);
  if (texts.length === 0) return true;
  return texts.every((t) => c.some((x) => x.includes(t) || t.includes(x)));
}

/**
 * Removes only the named sub-elements: the tag, the hook, an optional text field or a list item
 * on a built-in template, or a hidden element in a custom scene's HTML. Returns null when none of
 * the targets could be removed. Partial hits are kept (the rest of the graphic stays intact).
 */
function trySurgicalRemove(
  scene: ReelScene,
  targetRaw: string,
  opts: { hook?: string | undefined },
): { scene: ReelScene; hook?: null; removed: string[] } | null {
  const targets = targetRaw
    .split(/\s*\|\|\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !WHOLE_GRAPHIC_TARGETS.has(s.toLowerCase()))
    .slice(0, 4);
  if (targets.length === 0) return null;

  let working = scene;
  let hook: null | undefined;
  const removed: string[] = [];
  const optionalTextKeys = [
    'kicker',
    'top',
    'accent',
    'sub',
    'suffix',
    'body',
    'button',
    'doneTitle',
    'by',
    'author',
  ] as const;

  for (const target of targets) {
    const lower = normText(target);
    if (working.tag && normText(working.tag) === lower) {
      const rest = { ...working };
      delete rest.tag;
      const parsed = ReelSceneSchema.safeParse(rest);
      if (parsed.success) {
        working = parsed.data;
        removed.push(target);
        continue;
      }
    }
    if (opts.hook !== undefined && hook === undefined && normText(opts.hook) === lower) {
      hook = null;
      removed.push(target);
      continue;
    }
    if (working.content.template === 'custom') {
      const hidden = hideElementInHtml(working.content.html, target);
      if (hidden.hit && hidden.next.length <= 24_000) {
        const parsed = ReelSceneSchema.safeParse({
          ...working,
          content: { ...working.content, html: hidden.next },
        });
        if (parsed.success) {
          working = parsed.data;
          removed.push(target);
        }
      }
      continue;
    }
    const content: Record<string, unknown> = { ...(working.content as Record<string, unknown>) };
    const matchedKey = optionalTextKeys.find((k) => {
      const val = content[k];
      if (typeof val !== 'string' || !val.trim()) return false;
      const vl = normText(val);
      return vl === lower || (lower.length >= 3 && vl.includes(lower));
    });
    if (matchedKey) {
      delete content[matchedKey];
      const parsed = ReelSceneSchema.safeParse({ ...working, content });
      if (parsed.success) {
        working = parsed.data;
        removed.push(target);
        continue;
      }
    }
    const itemRemoved = applyRemoveItem(working, target);
    if (itemRemoved) {
      const parsed = ReelSceneSchema.safeParse({ ...working, content: itemRemoved });
      if (parsed.success) {
        working = parsed.data;
        removed.push(target);
      }
    }
  }
  if (removed.length === 0) return null;
  return { scene: working, ...(hook === null ? { hook: null } : {}), removed };
}

const removedMessage = (removed: readonly string[]) =>
  `Removed ${removed.map((r) => `"${r.slice(0, 28)}"`).join(' and ')}`.slice(0, 140);

function clearedSpeakerScene(scene: ReelScene): ReelScene | null {
  if (scene.content.template === 'none' && scene.layout === 'speaker') return null;
  const cleared: ReelScene = {
    id: scene.id,
    startMs: scene.startMs,
    endMs: scene.endMs,
    layout: 'speaker',
    content: { template: 'none' },
    ...(scene.notes ? { notes: scene.notes } : {}),
  };
  const parsed = ReelSceneSchema.safeParse(cleared);
  return parsed.success ? parsed.data : null;
}

/** Style-removal phrases ("remove bold", "remove the border", "remove shadow") that MUST map to CSS overrides, never `display: none`. */
function styleRemovalSpec(raw: string): string | null {
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/^(?:remove|delete|hide|clear|drop|get rid of|no)\s+(?:the\s+|this\s+|that\s+)?/, '')
    .trim();
  if (!s) return null;
  if (/^(?:bold|boldness|bold\s+weight|heavy\s+weight)$/.test(s)) return 'font-weight: 400';
  if (/^(?:italic|italics)$/.test(s)) return 'font-style: normal';
  if (/^(?:border|outline|stroke\s+border|frame\s+border)$/.test(s)) return 'border: none';
  if (/^(?:shadow|drop\s+shadow|box\s+shadow|glow|neon\s+glow)$/.test(s)) {
    return 'box-shadow: none; filter: none';
  }
  if (/^(?:underline|text\s+decoration)$/.test(s)) return 'text-decoration: none';
  if (/^(?:background|bg|background\s+color|fill\s+box)$/.test(s)) {
    return 'background-color: transparent';
  }
  return null;
}

/**
 * Applies a validated `reel.note.local` answer onto `ctx.scene`, verifying the resulting scene
 * against `ReelSceneSchema`. Any invalid or empty edit signals `escalate: true` so the caller can
 * offer local-LLM/cloud escalation without ever corrupting the scene or silently spending credits.
 */
export function applyReelNoteLocal(
  ctx: ReelNoteContext,
  out: ReelNoteLocalOutput,
  opts: {
    hook?: string | undefined;
    circledTexts?: readonly string[] | undefined;
    circledElements?: readonly CircledElementInfo[] | undefined;
    /** The user's note: tells "remove this" (the circled part) from "remove the graphic". */
    noteText?: string | undefined;
  } = {},
): AppliedLocalReelNote {
  const msg = out.message.trim() || 'Updated on-device';
  if (out.action === 'escalate') {
    return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
  }

  let changed = false;
  let nextScene: ReelScene = { ...ctx.scene };
  const to = out.to?.trim() ?? '';
  const from = out.from?.trim() ?? '';
  const primaryElement = opts.circledElements?.find((e) => SAFE_ELEMENT_SELECTOR_RE.test(e.selector));
  const primaryBuiltInElement = opts.circledElements?.find((e) => SAFE_BUILTIN_SELECTOR_RE.test(e.selector));
  const anyElement = primaryElement ?? primaryBuiltInElement ?? opts.circledElements?.[0];

  // 1. Explicit removal (`field: 'remove'`): first check CSS style-property removals ("remove bold",
  // "remove border", "remove shadow") so they NEVER hide the element itself; then surgical removal.
  if (out.field === 'remove') {
    const styleRemoveCss =
      styleRemovalSpec(from) ??
      styleRemovalSpec(to) ??
      (opts.noteText ? styleRemovalSpec(opts.noteText) : null);
    if (styleRemoveCss) {
      if (nextScene.content.template === 'custom') {
        const styled = applyCustomElementStyle(nextScene.content, styleRemoveCss, anyElement);
        if (styled) {
          const parsed = ReelSceneSchema.safeParse({ ...nextScene, content: styled });
          if (parsed.success) {
            return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
          }
        }
      } else {
        const circled = (opts.circledTexts ?? []).map((t) => t.trim()).filter(Boolean);
        const broadCircle = circled.length >= 2 && circledCoversScene(nextScene, circled);
        const styled = applyBuiltInSceneStyle(
          nextScene,
          styleRemoveCss,
          broadCircle ? undefined : primaryBuiltInElement,
        );
        if (styled) {
          const parsed = ReelSceneSchema.safeParse(styled);
          if (parsed.success) {
            return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
          }
        }
      }
      return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
    }
    const target = to.toLowerCase();
    const fromLower = from.toLowerCase();
    if (target === 'tag') {
      if (nextScene.tag) {
        const rest = { ...nextScene };
        delete rest.tag;
        const parsed = ReelSceneSchema.safeParse(rest);
        if (parsed.success) {
          return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
        }
      }
      return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
    }
    if (target === 'hook') {
      if (opts.hook !== undefined) {
        return {
          changed: true,
          escalate: false,
          scene: ctx.scene,
          hook: null,
          captions: [],
          message: msg,
        };
      }
      return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
    }
    if (target === 'strike') {
      const toggled = applyStyleToggle(nextScene, 'no-strike');
      if (toggled) {
        const parsed = ReelSceneSchema.safeParse({ ...nextScene, content: toggled });
        if (parsed.success) {
          return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
        }
      }
      return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
    }
    // Icon/symbol removal: works on built-in icon templates AND on circled SVG/icon elements in custom scenes.
    const wantsIconOrSymbol =
      target === 'icon' ||
      ICON_SYNONYM_RE.test(target) ||
      ICON_SYNONYM_RE.test(fromLower) ||
      (opts.noteText !== undefined && ICON_SYNONYM_RE.test(opts.noteText));
    if (wantsIconOrSymbol && nextScene.content.template !== 'custom') {
      const updated = applyIconEdit(nextScene, '', from);
      if (updated) {
        const parsed = ReelSceneSchema.safeParse({ ...nextScene, content: updated });
        if (parsed.success) {
          return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
        }
      }
    }
    if (target === 'kicker' || target === 'sub') {
      if (nextScene.content.template === 'custom') {
        const customRes = applyCustomTextEdit(
          nextScene.content,
          target,
          from,
          '',
          opts.circledTexts,
        );
        if (customRes.changed) {
          const parsed = ReelSceneSchema.safeParse({ ...nextScene, content: customRes.next });
          if (parsed.success) {
            return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
          }
        }
        return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
      }
      const keys =
        target === 'kicker'
          ? (['kicker', 'top', 'accent'] as const)
          : (['sub', 'suffix', 'body', 'button', 'doneTitle'] as const);
      const nextContent: Record<string, unknown> = { ...(nextScene.content as Record<string, unknown>) };
      const key = keys.find((k) => k in nextContent && nextContent[k]);
      if (key) {
        delete nextContent[key];
        const parsed = ReelSceneSchema.safeParse({ ...nextScene, content: nextContent });
        if (parsed.success) {
          return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
        }
      }
      return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
    }

    const circled = (opts.circledTexts ?? []).map((t) => t.trim()).filter(Boolean);
    const explicitWhole =
      opts.noteText !== undefined ? EXPLICIT_WHOLE_RE.test(opts.noteText) : target === 'graphic';

    // Helper: hide the best-matched circled visual element (SVG symbol, icon, image, badge, box) on custom or built-in scenes.
    const tryHideCircledElement = (): AppliedLocalReelNote | null => {
      if (nextScene.content.template === 'custom') {
        if (!primaryElement) return null;
        const hidden = applyCustomElementHide(nextScene.content, primaryElement.selector);
        if (!hidden) return null;
        const parsed = ReelSceneSchema.safeParse({ ...nextScene, content: hidden });
        if (!parsed.success) return null;
        return {
          changed: true,
          escalate: false,
          scene: parsed.data,
          captions: [],
          message: msg || `Removed ${primaryElement.label}`.slice(0, 140),
        };
      }
      if (!primaryBuiltInElement) return null;
      const hidden = applyBuiltInElementHide(nextScene, primaryBuiltInElement.selector);
      if (!hidden) return null;
      const parsed = ReelSceneSchema.safeParse(hidden);
      if (!parsed.success) return null;
      return {
        changed: true,
        escalate: false,
        scene: parsed.data,
        captions: [],
        message: msg || `Removed ${primaryBuiltInElement.label}`.slice(0, 140),
      };
    };

    // Surgical sub-element removal when a REAL specific text/item was named (never treat generic/part
    // words like "speaker", "symbol", "element", "icon", or "this" as literal text to search for!).
    const rawSpecific =
      from && !WHOLE_GRAPHIC_TARGETS.has(fromLower)
        ? from
        : to && !WHOLE_GRAPHIC_TARGETS.has(target)
          ? to
          : '';
    const isNonLiteralTarget =
      rawSpecific !== '' && NON_LITERAL_REMOVE_TARGETS.has(rawSpecific.toLowerCase());
    const explicitSpecific = isNonLiteralTarget ? '' : rawSpecific;

    if (explicitSpecific) {
      const surgical = trySurgicalRemove(nextScene, explicitSpecific, { hook: opts.hook });
      if (surgical) {
        return {
          changed: true,
          escalate: false,
          scene: surgical.scene,
          ...(surgical.hook !== undefined ? { hook: surgical.hook } : {}),
          captions: [],
          message: removedMessage(surgical.removed),
        };
      }
      // If the named text didn't match HTML directly (e.g. visual label or SVG symbol), try the circled element!
      if (!explicitWhole) {
        const hidElem = tryHideCircledElement();
        if (hidElem) return hidElem;
      }
      // Never nuke the entire slot graphic when the user asked to remove one specific item.
      return {
        changed: false,
        escalate: true,
        scene: ctx.scene,
        captions: [],
        message: `Couldn't find "${explicitSpecific.slice(0, 40)}" to remove on-device.`,
      };
    }

    // Non-literal element removal (e.g. Nano returned `to: "element"` / `to: "symbol"` / `from: "speaker"`):
    // hide the circled symbol/element/badge directly instead of clearing the whole graphic!
    if (isNonLiteralTarget && !explicitWhole) {
      // If user asked for a non-text symbol/icon/image, prefer hiding the circled SVG/icon/image element first!
      const preferVisualElement =
        primaryElement &&
        (primaryElement.kind === 'icon' ||
          primaryElement.kind === 'svg' ||
          primaryElement.kind === 'image' ||
          wantsIconOrSymbol);
      if (preferVisualElement) {
        const hidElem = tryHideCircledElement();
        if (hidElem) return hidElem;
      }
      if (circled.length > 0 && !circledCoversScene(nextScene, circled)) {
        const surgical = trySurgicalRemove(nextScene, circled.join(' || '), { hook: opts.hook });
        if (surgical) {
          return {
            changed: true,
            escalate: false,
            scene: surgical.scene,
            ...(surgical.hook !== undefined ? { hook: surgical.hook } : {}),
            captions: [],
            message: removedMessage(surgical.removed),
          };
        }
      }
      const hidElem = tryHideCircledElement();
      if (hidElem) return hidElem;
      if (nextScene.content.template !== 'custom') {
        const iconCleared = applyIconEdit(nextScene, '', '');
        if (iconCleared) {
          const parsed = ReelSceneSchema.safeParse({ ...nextScene, content: iconCleared });
          if (parsed.success) {
            return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
          }
        }
      }
      return {
        changed: false,
        escalate: true,
        scene: ctx.scene,
        captions: [],
        message: 'Couldn’t isolate that element on-device. Try circling it tighter or use Cloud.',
      };
    }

    // The model (or the note) asked for the whole graphic. When the circle holds only part of the
    // graphic and the note doesn't name the whole thing ("remove this" on one badge/symbol), remove
    // just the circled part; if that can't be done, escalate instead of clearing the scene.
    if (!explicitWhole) {
      if (circled.length > 0 && !circledCoversScene(nextScene, circled)) {
        const surgical = trySurgicalRemove(nextScene, circled.join(' || '), { hook: opts.hook });
        if (surgical) {
          return {
            changed: true,
            escalate: false,
            scene: surgical.scene,
            ...(surgical.hook !== undefined ? { hook: surgical.hook } : {}),
            captions: [],
            message: removedMessage(surgical.removed),
          };
        }
        const hidElem = tryHideCircledElement();
        if (hidElem) return hidElem;
        return {
          changed: false,
          escalate: true,
          scene: ctx.scene,
          captions: [],
          message: `Couldn't remove just "${circled[0]!.slice(0, 40)}" on-device.`,
        };
      }
      if (circled.length === 0 && primaryElement) {
        const hidElem = tryHideCircledElement();
        if (hidElem) return hidElem;
      }
    }

    const cleared = clearedSpeakerScene(nextScene);
    if (cleared) {
      return { changed: true, escalate: false, scene: cleared, captions: [], message: msg };
    }
    return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
  }

  // 2. Template swap (`field: 'swap'` or bare `out.template`): ONLY when the user explicitly asked
  // to swap templates and `to` is not CSS. Chrome Gemini Nano's constrained decoder often fills
  // optional enum fields (`template: "headline"`) even on `field: "style"` edits — never let a
  // hallucinated `template` destroy a scene or dump CSS into a new headline!
  const allowTemplateSwap =
    Boolean(out.template) &&
    (out.field === 'swap' || out.field === undefined) &&
    !looksLikeCssDeclarations(to) &&
    (opts.noteText === undefined || NOTE_WANTS_TEMPLATE_SWAP_RE.test(opts.noteText));
  if (allowTemplateSwap && out.template) {
    const swapped = buildSwappedContent(out.template, nextScene, to, from);
    if (swapped) {
      const speakerTpl = swapped.template === 'punch' || swapped.template === 'cta';
      const defaultGraphicLayout = ctx.look === 'cream' ? 'card' : 'split';
      const rawLayout =
        opts.noteText === undefined || NOTE_WANTS_LAYOUT_RE.test(opts.noteText)
          ? out.layout
          : undefined;
      const layout = speakerTpl
        ? 'speaker'
        : rawLayout && rawLayout !== 'speaker'
          ? rawLayout === 'card' && ctx.look === 'mono'
            ? 'split'
            : rawLayout === 'split' && ctx.look === 'cream'
              ? 'card'
              : rawLayout
          : nextScene.layout === 'speaker'
            ? defaultGraphicLayout
            : nextScene.layout;
      const rawBg =
        (opts.noteText === undefined || NOTE_WANTS_BG_RE.test(opts.noteText) ? out.bg : undefined) ??
        nextScene.bg ??
        (ctx.look === 'cream' ? 'cream' : 'light');
      const bg = rawBg === 'cream' && ctx.look === 'mono' ? 'light' : rawBg;
      const candidate: ReelScene = {
        ...nextScene,
        layout,
        ...(speakerTpl ? {} : { bg }),
        content: swapped,
      };
      if (speakerTpl) {
        delete candidate.bg;
        delete candidate.tag;
      }
      const parsed = ReelSceneSchema.safeParse(candidate);
      if (parsed.success) {
        return { changed: true, escalate: false, scene: parsed.data, captions: [], message: msg };
      }
    }
    if (out.field === 'swap') {
      return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
    }
  }

  // Custom scenes support bg, layout, tag, hook, caption, swap, surgical remove, and HTML text/stat edits.
  // Only structural custom code operations (adding new DOM items) escalate.
  if (
    ctx.scene.content.template === 'custom' &&
    out.field !== undefined &&
    CUSTOM_UNSUPPORTED_FIELDS.has(out.field) &&
    !isMisroutedStyleEdit(out.field, to, opts.noteText)
  ) {
    return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
  }

  // 3. Layout change (either via `layout` or `field: 'layout'`). Ignore hallucinated optional
  // `out.layout` when the user's note never asked to change the layout.
  const allowOptionalLayout =
    out.field === 'layout' || opts.noteText === undefined || NOTE_WANTS_LAYOUT_RE.test(opts.noteText);
  const rawLayout =
    (allowOptionalLayout ? out.layout : undefined) ??
    (out.field === 'layout' ? ReelLayoutSchema.safeParse(to.toLowerCase()).data : undefined);
  const wantedLayout =
    rawLayout === 'card' && ctx.look === 'mono'
      ? 'split'
      : rawLayout === 'split' && ctx.look === 'cream'
        ? 'card'
        : rawLayout;
  if (wantedLayout === 'speaker') {
    const cleared = clearedSpeakerScene(nextScene);
    if (cleared) {
      return { changed: true, escalate: false, scene: cleared, captions: [], message: msg };
    }
  } else if (wantedLayout !== undefined && wantedLayout !== nextScene.layout) {
    const speakerOnly = ['punch', 'cta', 'none'].includes(nextScene.content.template);
    if (!speakerOnly) {
      nextScene = { ...nextScene, layout: wantedLayout };
      changed = true;
    }
  }

  // 4. Background change (either via `bg` or `field: 'bg'`), normalized for look. Ignore
  // hallucinated optional `out.bg` when the user's note never asked to change background/color mode.
  const allowOptionalBg =
    out.field === 'bg' || opts.noteText === undefined || NOTE_WANTS_BG_RE.test(opts.noteText);
  const rawBg =
    (allowOptionalBg ? out.bg : undefined) ??
    (out.field === 'bg' ? ReelBgSchema.safeParse(to.toLowerCase()).data : undefined);
  const wantedBg = rawBg === 'cream' && ctx.look === 'mono' ? 'light' : rawBg;
  if (wantedBg !== undefined && wantedBg !== nextScene.bg) {
    nextScene = { ...nextScene, bg: wantedBg };
    changed = true;
  }

  // What the field itself must change (bg and layout alone don't count for a text edit).
  const beforeField = {
    content: JSON.stringify(nextScene.content),
    tag: nextScene.tag,
    css: nextScene.css,
  };

  // 5. Corner tag (empty string removes it). Never write CSS declarations into the tag!
  const effectiveField = isMisroutedStyleEdit(out.field, to, opts.noteText) ? 'style' : out.field;

  if (effectiveField === 'tag' && out.to !== undefined) {
    if (to === '' && nextScene.tag) {
      const rest = { ...nextScene };
      delete rest.tag;
      nextScene = rest;
      changed = true;
    } else if (to && to !== nextScene.tag) {
      nextScene = { ...nextScene, tag: to.slice(0, 28) };
      changed = true;
    }
  }

  // 6. Template content edits (including surgical HTML/script edits on `custom` scenes).
  let nextContent: Record<string, unknown> = {
    ...(nextScene.content as Record<string, unknown>),
  };

  if (
    nextScene.content.template === 'custom' &&
    effectiveField === 'style' &&
    to
  ) {
    const styled = applyCustomElementStyle(nextScene.content, to, anyElement);
    if (styled) {
      nextContent = styled as Record<string, unknown>;
      changed = true;
    }
  } else if (
    nextScene.content.template === 'custom' &&
    effectiveField === 'icon' &&
    (to === '' || /^(none|remove|off)$/i.test(to)) &&
    primaryElement
  ) {
    const hidden = applyCustomElementHide(nextScene.content, primaryElement.selector);
    if (hidden) {
      nextContent = hidden as Record<string, unknown>;
      changed = true;
    }
  } else if (
    nextScene.content.template === 'custom' &&
    effectiveField &&
    (effectiveField === 'replace' ||
      effectiveField === 'title' ||
      effectiveField === 'kicker' ||
      effectiveField === 'sub' ||
      effectiveField === 'value' ||
      effectiveField === 'remove_item')
  ) {
    const customEdit = applyCustomTextEdit(
      nextScene.content,
      effectiveField,
      from,
      to,
      opts.circledTexts,
    );
    if (customEdit.changed) {
      nextContent = customEdit.next;
      changed = true;
    }
  } else if (effectiveField === 'title' && to) {
    const key = (['title', 'headline', 'text', 'keyword', 'label', 'name'] as const).find(
      (k) => k in nextContent,
    );
    const maxLen = TITLE_MAX_BY_TEMPLATE[nextScene.content.template] ?? 60;
    const fitted = fit(to, maxLen);
    if (key && fitted && nextContent[key] !== fitted) {
      nextContent = { ...nextContent, [key]: fitted };
      changed = true;
    } else if (
      (nextScene.content.template === 'statement' || nextScene.content.template === 'quote') &&
      nextScene.content.lines.length > 0
    ) {
      const lineMax = nextScene.content.template === 'statement' ? 22 : 60;
      const lines = nextScene.content.lines.map((l, i) =>
        i === 0 ? { ...l, text: fit(to, lineMax, l.text) } : l,
      );
      if (lines[0]!.text !== nextScene.content.lines[0]!.text) {
        nextContent = { ...nextContent, lines };
        changed = true;
      }
    }
  } else if (effectiveField === 'kicker' && out.to !== undefined) {
    const key = (['kicker', 'label', 'top', 'verb', 'accent'] as const).find((k) => k in nextContent);
    if (to === '' && key && (key === 'kicker' || key === 'top' || key === 'accent') && nextContent[key]) {
      const copy = { ...nextContent };
      delete copy[key];
      nextContent = copy;
      changed = true;
    } else if (to && key) {
      const maxLen = key === 'verb' ? 14 : key === 'top' ? 28 : 36;
      const fitted = fit(to, maxLen);
      if (fitted && nextContent[key] !== fitted) {
        nextContent = { ...nextContent, [key]: fitted };
        changed = true;
      }
    } else if (
      to &&
      (nextScene.content.template === 'headline' ||
        nextScene.content.template === 'list' ||
        nextScene.content.template === 'checklist' ||
        nextScene.content.template === 'counter' ||
        nextScene.content.template === 'image')
    ) {
      const maxLen = nextScene.content.template === 'counter' ? 36 : 40;
      nextContent = { ...nextContent, kicker: fit(to, maxLen) };
      changed = true;
    } else if (to && nextScene.content.template === 'punch') {
      nextContent = { ...nextContent, top: fit(to, 28) };
      changed = true;
    }
  } else if (effectiveField === 'sub' && out.to !== undefined) {
    const key = (['sub', 'suffix', 'body', 'button', 'doneTitle', 'task'] as const).find(
      (k) => k in nextContent,
    );
    if (to === '' && key && nextContent[key]) {
      const copy = { ...nextContent };
      delete copy[key];
      nextContent = copy;
      changed = true;
    } else if (to && key) {
      const maxLen = key === 'suffix' ? 8 : key === 'doneTitle' ? 40 : 80;
      const fitted = fit(to, maxLen);
      if (fitted && nextContent[key] !== fitted) {
        nextContent = { ...nextContent, [key]: fitted };
        changed = true;
      }
    } else if (
      to &&
      (nextScene.content.template === 'headline' ||
        nextScene.content.template === 'progress' ||
        nextScene.content.template === 'browser' ||
        nextScene.content.template === 'logo')
    ) {
      nextContent = { ...nextContent, sub: fit(to, 80) };
      changed = true;
    }
  } else if (effectiveField === 'value' && to) {
    if (nextScene.content.template === 'counter') {
      const patched = applyCounterValuePatch(nextContent, to);
      if (patched.changed) {
        nextContent = patched.next;
        changed = true;
      }
    } else if (nextScene.content.template === 'clip') {
      const lower = to.toLowerCase();
      let zoom: number | null = null;
      if (/^(no zoom|reset|off|1x?)$/.test(lower)) zoom = 1;
      else if (/zoom in|closer|more/.test(lower)) zoom = Math.min(2.5, Number((nextScene.content.zoom + 0.35).toFixed(2)));
      else if (/zoom out|less|wider/.test(lower)) zoom = Math.max(1, Number((nextScene.content.zoom - 0.35).toFixed(2)));
      else {
        const parsedVal = parseCounterValue(to);
        if (parsedVal && parsedVal.value >= 1 && parsedVal.value <= 2.5) zoom = parsedVal.value;
      }
      if (zoom !== null && zoom !== nextScene.content.zoom) {
        nextContent = { ...nextContent, zoom };
        changed = true;
      }
    } else if (nextScene.content.template === 'chart') {
      const parsedVal = parseCounterValue(to);
      if (parsedVal && from) {
        const idx = matchItemIndex(nextScene.content.points, from, (p) => p.label);
        if (idx >= 0 && nextScene.content.points[idx]!.value !== parsedVal.value) {
          const points = nextScene.content.points.map((p, i) =>
            i === idx ? { ...p, value: parsedVal.value } : p,
          );
          nextContent = { ...nextContent, points };
          changed = true;
        }
      } else if (!parsedVal && to.length <= 6 && to !== nextScene.content.unit) {
        nextContent = { ...nextContent, unit: to };
        changed = true;
      }
    }
  } else if (effectiveField === 'replace' && from && out.to !== undefined) {
    const pairs = splitReplacementPairs(from, to);
    let applied = 0;
    for (const [f, t] of pairs) {
      if (nextContent.template === 'counter') {
        const c = nextContent as { value: number; prefix?: string; suffix?: string; label: string };
        const formatted = `${c.prefix ?? ''}${c.value}${c.suffix ?? ''}`.trim().toLowerCase();
        const plain = `${c.value}${c.suffix ?? ''}`.trim().toLowerCase();
        const fLower = f.toLowerCase();
        const parsedFrom = parseCounterValue(f);
        const isCounterStatTarget =
          fLower === formatted ||
          fLower === plain ||
          fLower === String(c.value) ||
          GENERIC_STAT_RE.test(f) ||
          (parsedFrom !== null && parsedFrom.value === c.value);
        if (isCounterStatTarget && parseCounterValue(t)) {
          const patched = applyCounterValuePatch(nextContent, t);
          nextContent = patched.next;
          applied += 1;
          continue;
        }
        if (GENERIC_HEADLINE_RE.test(f) && t) {
          const fitted = fit(t, 36);
          if (fitted) {
            nextContent = { ...nextContent, label: fitted };
            applied += 1;
          }
          continue;
        }
      }

      if (nextContent.template === 'chart' && Array.isArray(nextContent.points)) {
        const pts = nextContent.points as { label: string; value: number }[];
        const parsedVal = parseCounterValue(t);
        const idx = matchItemIndex(pts, f, (p) => p.label);
        if (idx >= 0 && parsedVal) {
          nextContent = {
            ...nextContent,
            points: pts.map((p, i) => (i === idx ? { ...p, value: parsedVal.value } : p)),
          };
          applied += 1;
          continue;
        }
      }

      // Generic targets first ("headline || stat"): a literal search for the word "headline"
      // would otherwise rewrite a title that merely contains it.
      if (GENERIC_HEADLINE_RE.test(f) && t) {
        const key = (['title', 'headline', 'text', 'keyword', 'label', 'name'] as const).find(
          (k) => k in nextContent,
        );
        const maxLen = TITLE_MAX_BY_TEMPLATE[String(nextContent.template)] ?? 60;
        const fitted = fit(t, maxLen);
        if (key && fitted) {
          nextContent = { ...nextContent, [key]: fitted };
          applied += 1;
          continue;
        }
      }
      if (GENERIC_STAT_RE.test(f) && t) {
        const rNum = replaceFirstNumberInObject(nextContent, t);
        if (rNum.hit && rNum.next && typeof rNum.next === 'object') {
          nextContent = rNum.next as Record<string, unknown>;
          applied += 1;
          continue;
        }
      }

      const r = replaceTextInObject(nextContent, f, t);
      if (r.hit && r.next && typeof r.next === 'object') {
        nextContent = r.next as Record<string, unknown>;
        applied += 1;
      }
    }
    // Every pair or none (no silent half edits); the deterministic net or the cloud gets a turn.
    if (pairs.length > 0 && applied === pairs.length) {
      changed = true;
    } else {
      return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
    }
  } else if (effectiveField === 'add_item' && to) {
    const added = applyAddItem(nextScene, to);
    if (added) {
      nextContent = added as Record<string, unknown>;
      changed = true;
    }
  } else if (effectiveField === 'remove_item' && (from || to)) {
    const removed = applyRemoveItem(nextScene, from || to);
    if (removed) {
      nextContent = removed as Record<string, unknown>;
      changed = true;
    }
  } else if (effectiveField === 'icon' && out.to !== undefined) {
    const updated = applyIconEdit(nextScene, to, from);
    if (updated) {
      nextContent = updated as Record<string, unknown>;
      changed = true;
    }
  } else if (effectiveField === 'style' && to) {
    const toggled = applyStyleToggle(nextScene, to);
    if (toggled) {
      nextContent = toggled as Record<string, unknown>;
      changed = true;
    } else {
      const circled = (opts.circledTexts ?? []).map((t) => t.trim()).filter(Boolean);
      const broadCircle = circled.length >= 2 && circledCoversScene(nextScene, circled);
      const builtInTarget = broadCircle ? undefined : primaryBuiltInElement;
      const styledBuiltIn = applyBuiltInSceneStyle(nextScene, to, builtInTarget);
      if (styledBuiltIn) {
        nextScene = styledBuiltIn;
        changed = true;
      }
    }
  }

  const contentChanged = JSON.stringify(nextContent) !== beforeField.content;
  const cssChanged = nextScene.css !== beforeField.css;
  nextScene = { ...nextScene, content: nextContent as ReelScene['content'] };
  const parsed = ReelSceneSchema.safeParse(nextScene);
  if (!parsed.success) {
    return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
  }
  nextScene = parsed.data;

  // 7. Hook text on scene 1 (only when the reel shows a hook; empty string removes it).
  let nextHook: string | null | undefined;
  if (effectiveField === 'hook' && opts.hook !== undefined && out.to !== undefined) {
    if (to === '') {
      nextHook = null;
      changed = true;
    } else if (to !== opts.hook) {
      nextHook = to.slice(0, 60);
      changed = true;
    }
  }

  // 8. Caption word fix.
  const captions: { find: string; replace: string }[] = [];
  if (out.field === 'caption' && from && to && from.toLowerCase() !== to.toLowerCase()) {
    if (findWordRun(ctx.words, from)) {
      captions.push({ find: from, replace: to });
      changed = true;
    }
  }

  // Hard safety invariant: NEVER let CSS declarations leak into visible scene text, tag, or hook.
  const prevTexts = new Set(extractSceneTexts(ctx.scene.content).map((s) => s.toLowerCase()));
  const leakedCssInText =
    extractSceneTexts(nextScene.content).some(
      (t) => !prevTexts.has(t.toLowerCase()) && looksLikeCssDeclarations(t),
    ) ||
    (nextScene.tag !== ctx.scene.tag && Boolean(nextScene.tag && looksLikeCssDeclarations(nextScene.tag))) ||
    (typeof nextHook === 'string' && looksLikeCssDeclarations(nextHook));
  if (leakedCssInText) {
    return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
  }

  // A named field that changed nothing means the edit didn't land: never report a half edit
  // (e.g. only the background) as done.
  const fieldLanded =
    contentChanged ||
    cssChanged ||
    nextScene.tag !== beforeField.tag ||
    nextHook !== undefined ||
    captions.length > 0;
  if (out.field !== undefined && out.field !== 'bg' && out.field !== 'layout' && !fieldLanded) {
    return { changed: false, escalate: true, scene: ctx.scene, captions: [], message: msg };
  }

  return {
    changed,
    escalate: !changed,
    scene: nextScene,
    ...(nextHook !== undefined ? { hook: nextHook } : {}),
    captions,
    message: msg,
  };
}

/**
 * Deterministic safety net for unambiguous single-intent frame notes (surgical or whole-graphic
 * removal, remove tag/hook/kicker/sub/strike, switch background or layout, template-native
 * toggles, and text-preserving swaps) when Gemini Nano conservatively returns `escalate` or throws.
 * Every result is validated through `applyReelNoteLocal`.
 */
export function tryDeterministicReelNote(
  ctx: ReelNoteContext,
  noteText: string,
  opts: {
    hook?: string | undefined;
    parts?: readonly ('graphic' | 'speaker' | 'caption' | 'tag' | 'hook')[] | undefined;
    circledTexts?: readonly string[] | undefined;
    circledElements?: readonly CircledElementInfo[] | undefined;
  } = {},
): AppliedLocalReelNote | null {
  const raw = noteText.trim();
  const lower = raw.toLowerCase().replace(/[.!?]+$/, '').trim();
  if (!lower) return null;

  const attempt = (out: ReelNoteLocalOutput): AppliedLocalReelNote | null => {
    const res = applyReelNoteLocal(ctx, out, {
      hook: opts.hook,
      circledTexts: opts.circledTexts,
      circledElements: opts.circledElements,
      noteText: raw,
    });
    return res.changed && !res.escalate ? res : null;
  };

  // Style-property removal ("remove bold", "remove border", "remove shadow", "remove italic"):
  // must run BEFORE generic text/element removal so it never hides the element itself!
  const directStyleRemoval = styleRemovalSpec(lower);
  if (directStyleRemoval && /^(remove|delete|hide|clear|drop|get rid of|no)\b/.test(lower)) {
    const styled = attempt({
      action: 'edit',
      field: 'style',
      to: directStyleRemoval,
      message: 'Updated visual style',
    });
    if (styled) return styled;
  }

  // Explicit part removals: tag, hook, kicker, subtitle, strike/red X, icon/symbol/emoji.
  if (/^(remove|delete|hide|clear|drop|get rid of)\s+(this\s+|the\s+|that\s+)?(corner\s+)?tag$/.test(lower)) {
    return attempt({ action: 'edit', field: 'remove', to: 'tag', message: 'Removed the tag' });
  }
  if (/^(remove|delete|hide|clear|drop|get rid of)\s+(this\s+|the\s+|that\s+)?hook(\s+banner)?$/.test(lower)) {
    return attempt({ action: 'edit', field: 'remove', to: 'hook', message: 'Removed the hook' });
  }
  if (/^(remove|delete|hide|clear|drop|get rid of)\s+(this\s+|the\s+|that\s+)?(kicker|eyebrow|top label)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'remove', to: 'kicker', message: 'Removed the kicker' });
  }
  if (/^(remove|delete|hide|clear|drop|get rid of)\s+(this\s+|the\s+|that\s+)?(sub|subtitle|subtext)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'remove', to: 'sub', message: 'Removed the subtitle' });
  }
  if (/^(remove|delete|hide|clear)\s+(this\s+|the\s+|that\s+)?(red\s+)?(strike|slash|x|cross)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'remove', to: 'strike', message: 'Removed the strike' });
  }
  if (
    /^(remove|delete|hide|clear|drop|get rid of)\s+(this\s+|the\s+|that\s+)?(icon|symbol|emoji|glyph|emblem|arrow|shape|dot|star|logo|image|picture|box|badge|element)$/.test(
      lower,
    )
  ) {
    return attempt({ action: 'edit', field: 'remove', to: 'element', message: 'Removed the circled element' });
  }

  // Explicit whole-graphic removal: "remove graphic", "delete the whole card", "just show me", "no graphic".
  if (
    /^(remove|delete|hide|clear|drop|get rid of)\s+(the\s+|this\s+|that\s+)?(whole\s+|entire\s+)?(graphic|overlay|card|scene|counter|panel|animation|chart)$/.test(
      lower,
    ) ||
    /^(just\s+show\s+me|speaker\s+only|no\s+graphic|hide\s+graphic|show\s+only\s+me|only\s+speaker)$/.test(
      lower,
    )
  ) {
    return attempt({ action: 'edit', field: 'remove', to: 'graphic', message: 'Removed the graphic' });
  }

  // Deictic removal ("remove this", "delete it", "hide this", "remove this symbol/badge/text/label"):
  // surgically removes ONLY the circled sub-item or visual element first!
  if (
    /^(remove|delete|hide|clear|drop|get rid of)(\s+(this|it|that))?(\s+(text|label|badge|item|bullet|line|element|box|visual|part|symbol|icon|emoji|shape|arrow|image|thing))?$/.test(
      lower,
    )
  ) {
    const primary = opts.parts?.[0];
    if (primary === 'tag' && ctx.scene.tag) {
      return attempt({ action: 'edit', field: 'remove', to: 'tag', message: 'Removed the tag' });
    }
    if (primary === 'hook' && opts.hook !== undefined) {
      return attempt({ action: 'edit', field: 'remove', to: 'hook', message: 'Removed the hook' });
    }
    const circled = (opts.circledTexts ?? []).map((t) => t.trim()).filter(Boolean);
    const hasVisualElem = Boolean(
      opts.circledElements?.some(
        (e) => SAFE_ELEMENT_SELECTOR_RE.test(e.selector) || SAFE_BUILTIN_SELECTOR_RE.test(e.selector),
      ),
    );
    // Part of the graphic circled: remove only that part, or nothing (never the whole scene).
    if (circled.length > 0 && !circledCoversScene(ctx.scene, circled)) {
      return attempt({
        action: 'edit',
        field: 'remove',
        from: circled.slice(0, 4).join(' || '),
        message: `Removed "${circled[0]!.slice(0, 28)}"`,
      });
    }
    if (hasVisualElem) {
      return attempt({ action: 'edit', field: 'remove', to: 'element', message: 'Removed the circled element' });
    }
    // Only clear the whole graphic when the user didn't explicitly ask to remove a sub-part ("text/label/badge/symbol").
    if (!/\b(text|label|badge|item|bullet|line|part|symbol|icon|emoji|shape|arrow|image|element)\b/.test(lower)) {
      return attempt({ action: 'edit', field: 'remove', to: 'graphic', message: 'Removed the graphic' });
    }
    return null;
  }

  // Named visible-text removal: "remove SOUTH PORTICO", "hide the 40% badge", "delete Private".
  const namedRemove = /^(?:remove|delete|hide|drop|get rid of)\s+(?:the\s+)?["“]?(.+?)["”]?(?:\s+(?:text|label|badge|item|bullet|line))?$/.exec(
    lower,
  );
  if (namedRemove?.[1]) {
    const query = namedRemove[1].trim();
    if (query.length >= 2 && !WHOLE_GRAPHIC_TARGETS.has(query)) {
      const candidates = [...(opts.circledTexts ?? []), ...extractSceneTexts(ctx.scene.content)];
      const matched = candidates.find(
        (c) => c.toLowerCase() === query || c.toLowerCase().includes(query),
      );
      if (matched) {
        const surgical = attempt({
          action: 'edit',
          field: 'remove',
          from: matched,
          message: `Removed "${matched.slice(0, 28)}"`,
        });
        if (surgical) return surgical;
      }
    }
  }

  // Unambiguous background switches.
  if (/^(make\s+(it|this|bg|background)\s+)?(dark|darker|dark\s+mode|dark\s+bg|dark\s+background)$/.test(lower)) {
    return attempt({ action: 'edit', bg: 'dark', message: 'Switched to dark background' });
  }
  if (/^(make\s+(it|this|bg|background)\s+)?(light|lighter|white|light\s+mode|light\s+bg|light\s+background)$/.test(lower)) {
    return attempt({ action: 'edit', bg: 'light', message: 'Switched to light background' });
  }
  if (/^(make\s+(it|this|bg|background)\s+)?(cream|warm|cream\s+bg|cream\s+background)$/.test(lower)) {
    return attempt({ action: 'edit', bg: 'cream', message: 'Switched to cream background' });
  }

  // Unambiguous layout switches.
  if (/^(make\s+(it|this)\s+)?(full|fullscreen|full\s+screen)(\s+layout)?$/.test(lower)) {
    return attempt({ action: 'edit', layout: 'full', message: 'Switched to full screen' });
  }
  if (/^(make\s+(it|this)\s+)?(split|split\s+screen)(\s+layout)?$/.test(lower)) {
    return attempt({ action: 'edit', layout: 'split', message: 'Switched to split layout' });
  }
  if (/^(make\s+(it|this)\s+)?(card)(\s+layout)?$/.test(lower)) {
    return attempt({ action: 'edit', layout: 'card', message: 'Switched to card layout' });
  }
  if (/^(make\s+(it|this)\s+)?(pip|picture\s+in\s+picture)$/.test(lower)) {
    return attempt({ action: 'edit', layout: 'pip', message: 'Switched to picture-in-picture' });
  }

  // Template-native style toggles.
  if (/^(switch\s+to\s+|make\s+(it|this)\s+(a\s+)?)?(bar\s+chart|bars)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'bars', message: 'Switched to bar chart' });
  }
  if (/^(switch\s+to\s+|make\s+(it|this)\s+(a\s+)?)?(line\s+chart|line)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'line', message: 'Switched to line chart' });
  }
  if (/^(swap|flip|reverse)(\s+(the\s+)?sides)?$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'swap', message: 'Swapped comparison sides' });
  }
  if (/^(make\s+left\s+win|left\s+wins)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'left', message: 'Highlighted left side' });
  }
  if (/^(make\s+right\s+win|right\s+wins)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'right', message: 'Highlighted right side' });
  }
  if (/^(add\s+(a\s+)?(red\s+)?(strike|slash|x|cross))$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'strike', message: 'Added strike' });
  }
  if (/^(full\s+bleed|make\s+(it|this)\s+full\s+bleed)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'bleed', message: 'Switched to full bleed' });
  }
  if (/^(frame\s+(it|this)|put\s+in\s+a\s+frame)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'frame', message: 'Framed image' });
  }
  if (/^(screen\s+window|mac\s+window|put\s+in\s+a\s+window)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'screen-window', message: 'Switched to window frame' });
  }
  if (/^(mute(\s+clip)?)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'mute', message: 'Muted clip' });
  }
  if (/^(unmute(\s+clip)?|solo(\s+audio)?)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'style', to: 'solo', message: 'Unmuted clip' });
  }
  if (/^(zoom\s+in(\s+more)?)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'value', to: 'zoom in', message: 'Zoomed in' });
  }
  if (/^(zoom\s+out|no\s+zoom|reset\s+zoom)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'value', to: lower, message: 'Updated zoom' });
  }

  // Simple text-preserving template conversions.
  if (/^(make\s+(it|this)\s+(a\s+)?|turn\s+(it|this)\s+into\s+(a\s+)?)(headline|title\s+card)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'swap', template: 'headline', message: 'Switched to headline' });
  }
  if (/^(make\s+(it|this)\s+(a\s+)?|turn\s+(it|this)\s+into\s+(a\s+)?)(punch|punchline)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'swap', template: 'punch', message: 'Switched to punchline' });
  }
  if (/^(make\s+(it|this)\s+(a\s+)?|turn\s+(it|this)\s+into\s+(a\s+)?)(quote)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'swap', template: 'quote', message: 'Switched to quote' });
  }
  if (/^(make\s+(it|this)\s+(a\s+)?|turn\s+(it|this)\s+into\s+(a\s+)?)(statement)$/.test(lower)) {
    return attempt({ action: 'edit', field: 'swap', template: 'statement', message: 'Switched to statement' });
  }

  // Visual style fallback for BOTH custom scenes (circled element) and built-in scenes ("make it smaller and not bold", "make it coral", "move it up").
  const canStyleCustom =
    ctx.scene.content.template === 'custom' &&
    Boolean(opts.circledElements?.some((e) => SAFE_ELEMENT_SELECTOR_RE.test(e.selector)));
  if (
    (canStyleCustom || ctx.scene.content.template !== 'custom') &&
    !/\b(say|says|read|reads|write|rewrite|replace|rename)\b/.test(lower) &&
    /\b(smaller|bigger|larger|huge|tiny|bold|unbold|normal weight|regular weight|italic|uppercase|lowercase|move\s+(?:it\s+)?(?:up|down|left|right)|shift\s+(?:it\s+)?(?:up|down|left|right)|nudge\s+(?:it\s+)?(?:up|down|left|right)|rotate|tilt|flip|fade|faded|dim|subtle|glow|shadow|no border|borderless|hide border|remove border|rounded|pill|invert|color|#[0-9a-f]{3,8}|red|crimson|coral|orange|amber|gold|yellow|lime|green|emerald|mint|teal|cyan|sky|blue|navy|indigo|purple|violet|magenta|pink|rose|gray|grey|silver)\b/.test(
      lower,
    )
  ) {
    const styled = attempt({
      action: 'edit',
      field: 'style',
      to: raw,
      message: 'Updated visual style',
    });
    if (styled) return styled;
  }

  return tryCompoundReelNote(ctx, raw, opts)?.applied ?? null;
}

// ----- compound notes ("change the headline to X, make it light and update the stat to 300ms") ----

const CLAUSE_VERBS =
  'change|update|set|make|rename|replace|edit|turn|switch|use|remove|delete|hide|drop|put|add|swap|show|give|move';
const CLAUSE_SPLIT_RE = new RegExp(
  `\\s*(?:,\\s*(?:and\\s+|then\\s+)?|;\\s*|\\s+and\\s+(?:then\\s+)?|\\s+then\\s+)(?=(?:${CLAUSE_VERBS})\\b)`,
  'i',
);
const SET_CLAUSE_RE =
  /^(?:change|update|set|make|rename|replace|edit|turn)\s+(?:the\s+|this\s+)?(.+?)\s+(?:to|into|as|say|says|read|reads|=)\s+(.+)$/i;
const BG_CLAUSE_RE =
  /^(?:(?:make|turn|set|switch|change)\s+(?:it|this|the\s+(?:background|bg|scene)|bg|background)\s+(?:to\s+)?|switch\s+to\s+|use\s+(?:a\s+)?)?(light|white|dark|black|cream)(?:\s+(?:mode|bg|background|theme|look))?$/i;
const LAYOUT_CLAUSE_RE =
  /^(?:(?:make|turn|switch|change)\s+(?:it|this|the\s+layout)?\s*(?:to\s+)?|use\s+(?:a\s+)?)?(full\s*screen|full|split(?:\s+screen)?|picture\s+in\s+picture|pip)(?:\s+layout)?$/i;
const STAT_TARGET_RE = /^(?:stat|number|metric|value|counter|figure|percent|percentage|count)$/i;
const SUB_TARGET_RE = /^(?:sub|subtitle|subtext|subheading|subhead|tagline)$/i;
const KICKER_TARGET_RE = /^(?:kicker|eyebrow|top\s+label|label\s+above)$/i;
const TAG_TARGET_RE = /^(?:tag|corner\s+tag)$/i;

const unquote = (v: string) =>
  v
    .trim()
    .replace(/^["“'‘]+|["”'’.!]+$/g, '')
    .trim();

/** One clause as a `reel.note.local` answer, or null when the clause isn't understood. */
function clauseToOutput(scene: ReelScene, clause: string): ReelNoteLocalOutput | null {
  const c = clause.trim().replace(/[.!]+$/, '');
  if (!c) return null;
  const bg = BG_CLAUSE_RE.exec(c);
  if (bg?.[1]) {
    const v = bg[1].toLowerCase();
    const wanted = v === 'white' ? 'light' : v === 'black' ? 'dark' : (v as 'light' | 'dark' | 'cream');
    return { action: 'edit', bg: wanted, message: `Switched to ${wanted} background` };
  }
  const lay = LAYOUT_CLAUSE_RE.exec(c);
  if (lay?.[1]) {
    const v = lay[1].toLowerCase();
    const layout = v.startsWith('full') ? 'full' : v.startsWith('split') ? 'split' : 'pip';
    return { action: 'edit', layout, message: `Switched to ${layout} layout` };
  }
  const set = SET_CLAUSE_RE.exec(c);
  if (!set?.[1] || !set[2]) return null;
  const target = set[1].trim().replace(/^(?:the|this)\s+/i, '');
  const value = unquote(set[2]);
  if (!value) return null;
  if (GENERIC_HEADLINE_RE.test(target)) {
    return { action: 'edit', field: 'title', to: value, message: 'Updated the headline' };
  }
  if (STAT_TARGET_RE.test(target)) {
    return scene.content.template === 'counter'
      ? { action: 'edit', field: 'value', to: value, message: `Updated the stat to ${value}` }
      : { action: 'edit', field: 'replace', from: 'stat', to: value, message: `Updated the stat to ${value}` };
  }
  if (SUB_TARGET_RE.test(target)) return { action: 'edit', field: 'sub', to: value, message: 'Updated the subtitle' };
  if (KICKER_TARGET_RE.test(target)) return { action: 'edit', field: 'kicker', to: value, message: 'Updated the label' };
  if (TAG_TARGET_RE.test(target)) return { action: 'edit', field: 'tag', to: value, message: 'Updated the tag' };
  // `change "40%" to "300ms"`: an exact visible text.
  const literal = unquote(target);
  if (literal.length < 2) return null;
  return { action: 'edit', field: 'replace', from: literal, to: value, message: `Updated "${literal.slice(0, 24)}"` };
}

/**
 * Deterministic parser for notes made of plain clauses ("change the headline to X, make it light
 * and update the stat to 300ms"). Every clause must be understood and must land, applied in order
 * through `applyReelNoteLocal` (so each step is schema-checked); otherwise null and nothing
 * changes. Multi-edit notes are where a 3–4B on-device model is least reliable, so the editor runs
 * this before Gemini Nano when a note has two or more clauses.
 */
export function tryCompoundReelNote(
  ctx: ReelNoteContext,
  noteText: string,
  opts: { hook?: string | undefined; circledTexts?: readonly string[] | undefined } = {},
): { applied: AppliedLocalReelNote; clauses: number } | null {
  const clauses = noteText
    .trim()
    .split(CLAUSE_SPLIT_RE)
    .map((c) => c.trim())
    .filter(Boolean)
    .slice(0, 6);
  if (clauses.length === 0) return null;
  let scene = ctx.scene;
  let hook: string | null | undefined;
  let currentHook = opts.hook;
  const messages: string[] = [];
  for (const clause of clauses) {
    const out = clauseToOutput(scene, clause);
    if (!out) return null;
    // "make it light" on a light scene is already done, not a failure.
    if (!out.field) {
      const bg = out.bg === 'cream' && ctx.look === 'mono' ? 'light' : out.bg;
      if ((bg === undefined || bg === scene.bg) && (out.layout === undefined || out.layout === scene.layout)) {
        messages.push(out.message);
        continue;
      }
    }
    const res = applyReelNoteLocal({ ...ctx, scene }, out, {
      hook: currentHook,
      circledTexts: opts.circledTexts,
      noteText: clause,
    });
    if (!res.changed || res.escalate) return null;
    scene = res.scene;
    if (res.hook !== undefined) {
      hook = res.hook;
      currentHook = res.hook ?? undefined;
    }
    messages.push(res.message);
  }
  return {
    clauses: clauses.length,
    applied: {
      changed: true,
      escalate: false,
      scene,
      ...(hook !== undefined ? { hook } : {}),
      captions: [],
      message: (clauses.length === 1 ? messages[0]! : `${clauses.length} edits: ${messages.join(', ')}`).slice(0, 140),
    },
  };
}

/** Runs the on-device reel note task (never reaches the cloud). */
export async function runReelNoteLocal(router: Router, input: ReelNoteLocalInput) {
  return router.run(reelNoteLocalTask(), input, { mode: 'ONLY_ON_DEVICE', allowCloud: false });
}
