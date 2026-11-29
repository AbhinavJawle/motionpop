import { existsSync } from 'node:fs';
import path from 'node:path';
import { getCommunitySkillById } from '@motionpop/ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SINGLE_MAX_CHARS } from './single';
import {
  handOffSampleVideo,
  handOffSampleVoiceover,
  SAMPLE_GRAPHIC_PROMPTS,
  SAMPLE_VIDEOS,
  SAMPLE_VOICEOVERS,
} from './samples';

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

describe('SAMPLE_VOICEOVERS', () => {
  it('bundles 3 Gemini TTS voiceovers (2 male, 1 female) with existing mp3 assets and registered skills', () => {
    expect(SAMPLE_VOICEOVERS).toHaveLength(3);
    expect(SAMPLE_VOICEOVERS.filter((v) => v.voiceGender === 'male')).toHaveLength(2);
    expect(SAMPLE_VOICEOVERS.filter((v) => v.voiceGender === 'female')).toHaveLength(1);
    const pub = path.resolve(process.cwd(), 'public');
    for (const v of SAMPLE_VOICEOVERS) {
      expect(existsSync(path.join(pub, v.audioUrl.replace(/^\//, '')))).toBe(true);
      expect(v.script.length).toBeGreaterThan(80);
      expect(getCommunitySkillById(v.recommendedSkillId)).toBeDefined();
    }
  });

  it('handOffSampleVoiceover fetches the mp3 and passes a 16:9 audio-only motion-graphic draft', async () => {
    const sample = SAMPLE_VOICEOVERS[1]!;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(new Uint8Array([0, 1, 2]), { status: 200 })),
    );
    handOffFile.mockResolvedValue({ ok: true });

    const res = await handOffSampleVoiceover(sample);
    expect(res).toEqual({ ok: true });
    expect(handOffFile).toHaveBeenCalledTimes(1);
    const [file, draft, extras, opts] = handOffFile.mock.calls[0]!;
    expect(file).toBeInstanceOf(File);
    expect(file.type).toBe('audio/mpeg');
    expect(file.name).toBe(sample.fileName);
    expect(draft.format).toBe('16:9');
    expect(draft.recipeId).toBe(sample.recommendedRecipeId);
    expect(draft.styleId).toBe(sample.recommendedStyleId);
    expect(draft.userSkillId).toBe(sample.recommendedSkillId);
    expect(draft.title).toBe(sample.title);
    expect(extras).toEqual([]);
    expect(opts).toEqual({ cleanup: false });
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
