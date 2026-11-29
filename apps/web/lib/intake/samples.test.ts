import { existsSync } from 'node:fs';
import path from 'node:path';
import { getCommunitySkillById } from '@motionpop/ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SINGLE_MAX_CHARS } from './single';
import { handOffSampleVideo, SAMPLE_GRAPHIC_PROMPTS, SAMPLE_VIDEOS } from './samples';

const handOffFile = vi.hoisted(() => vi.fn());
vi.mock('./hand-off', () => ({ handOffFile }));
vi.mock('./pending', () => ({
  readDraft: () => ({ format: '16:9', formatChosen: false, captions: true, cleanup: true }),
}));

afterEach(() => {
  vi.restoreAllMocks();
  handOffFile.mockReset();
});

describe('SAMPLE_VIDEOS', () => {
  it('bundles 4 talking-head sample clips with existing mp4 + poster assets', () => {
    expect(SAMPLE_VIDEOS).toHaveLength(4);
    const pub = path.resolve(process.cwd(), 'public');
    for (const v of SAMPLE_VIDEOS) {
      expect(existsSync(path.join(pub, v.videoUrl.replace(/^\//, '')))).toBe(true);
      expect(existsSync(path.join(pub, v.posterUrl.replace(/^\//, '')))).toBe(true);
      expect(v.description.length).toBeGreaterThan(20);
    }
  });

  it('handOffSampleVideo fetches the clip and passes a 9:16 draft + recommended recipe to handOffFile', async () => {
    const sample = SAMPLE_VIDEOS[0]!;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(new Uint8Array([0, 1, 2]), { status: 200 })),
    );
    handOffFile.mockResolvedValue({ ok: true });

    const res = await handOffSampleVideo(sample);
    expect(res).toEqual({ ok: true });
    expect(handOffFile).toHaveBeenCalledTimes(1);
    const [file, draft] = handOffFile.mock.calls[0]!;
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe(sample.fileName);
    expect(draft.format).toBe('9:16');
    expect(draft.recipeId).toBe(sample.recommendedRecipeId);
    expect(draft.title).toBe(sample.title);
  });

  it('returns a friendly error when fetching the sample clip fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));
    const res = await handOffSampleVideo(SAMPLE_VIDEOS[0]!);
    expect(res.ok).toBe(false);
    expect(handOffFile).not.toHaveBeenCalled();
  });
});

describe('SAMPLE_GRAPHIC_PROMPTS', () => {
  it('defines 4 concise prompts mapped to real registered community director skills', () => {
    expect(SAMPLE_GRAPHIC_PROMPTS).toHaveLength(4);
    for (const p of SAMPLE_GRAPHIC_PROMPTS) {
      expect(p.prompt.length).toBeGreaterThan(40);
      expect(p.prompt.length).toBeLessThanOrEqual(SINGLE_MAX_CHARS);
      const skill = getCommunitySkillById(p.skillId);
      expect(skill, `missing skill ${p.skillId}`).toBeDefined();
    }
  });
});
