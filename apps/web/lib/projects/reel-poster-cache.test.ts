import { EditorProjectSchema, type EditorProject } from '@motionpop/schemas';
import { afterEach, describe, expect, it } from 'vitest';
import { summaryFromDoc, toCloud } from './cloud-docs';
import {
  clearReelPosterCache,
  getReelPoster,
  posterSeekMs,
} from './reel-poster-cache';
import { summarise } from './summary';

afterEach(() => clearReelPosterCache());

function makeCustomMotionProject(over: Partial<EditorProject> = {}): EditorProject {
  return EditorProjectSchema.parse({
    schemaVersion: 1,
    id: 'p-motion',
    title: '99% Global Internet Schematic',
    format: '16:9',
    fps: 30,
    styleId: 'blueprint-schematic',
    durationMs: 14_000,
    voiceover: { src: 'idb:vo', durationMs: 14_000, source: 'upload' },
    reel: {
      v: 1,
      look: 'mono',
      graphicOnly: true,
      captions: false,
      scenes: [
        {
          id: 'sc-1',
          startMs: 0,
          endMs: 4000,
          layout: 'full',
          bg: 'dark',
          content: {
            template: 'custom',
            title: '99% Global Internet Schematic',
            brief: 'An architectural blueprint plate on deep drafting navy',
            html: '<div class="cable">99%</div>',
            css: '.cable { color: #38bdf8; }',
            script: 'return { seek(t) {} };',
            keyMomentMs: 2400,
          },
        },
        {
          id: 'sc-2',
          startMs: 4000,
          endMs: 9000,
          layout: 'full',
          bg: 'dark',
          content: {
            template: 'counter',
            value: 1400000,
            decimals: 0,
            prefix: '',
            suffix: ' km',
            label: 'Undersea cable',
          },
        },
      ],
    },
    transcript: {
      words: [],
      language: 'en',
      ranOn: 'device',
      timingQuality: 'word',
      cleaned: true,
    },
    slots: [],
    versions: [],
    createdAt: 100,
    updatedAt: 500,
    ...over,
  });
}

describe('reel-poster-cache', () => {
  it('populates a single-scene full-frame poster entry from summarise() for motion graphics', () => {
    const p = makeCustomMotionProject();
    summarise(p);
    const entry = getReelPoster(p.id);
    expect(entry).not.toBeNull();
    expect(entry?.mode).toBe('full');
    expect(entry?.format).toBe('16:9');
    expect(entry?.plan.scenes).toHaveLength(1);
    expect(entry?.plan.scenes[0]?.id).toBe('sc-1');
    expect(entry?.plan.captions).toBe(false);
    expect(entry?.durationMs).toBe(4000);
    expect(entry?.seekMs).toBe(2400);
  });

  it('populates the cache from Firestore summaryFromDoc() bodyJson even when preview is already saved', () => {
    const p = makeCustomMotionProject({ id: 'p-cloud' });
    const cloud = toCloud(p, 'u1');
    clearReelPosterCache();
    expect(getReelPoster('p-cloud')).toBeNull();

    const summary = summaryFromDoc('p-cloud', cloud.project);
    expect(summary?.preview?.kind).toBe('motion');

    const entry = getReelPoster('p-cloud');
    expect(entry).not.toBeNull();
    expect(entry?.mode).toBe('full');
    expect(entry?.plan.scenes[0]?.content.template).toBe('custom');
  });

  it('clamps early or zero keyMomentMs so frozen frames never capture an empty entrance', () => {
    const p = makeCustomMotionProject();
    const sc = p.reel!.scenes[0]!;
    const customWith = (keyMomentMs: number) => ({
      ...sc,
      content: {
        template: 'custom' as const,
        keyMomentMs,
        title: 'x',
        brief: '',
        html: '',
        css: '',
        script: 'return {seek(){}}',
      },
    });
    expect(posterSeekMs(customWith(0), 4000)).toBe(2480);
    expect(posterSeekMs(customWith(200), 4000)).toBe(1800);
    expect(posterSeekMs(customWith(3900), 4000)).toBe(3400);
  });
});
