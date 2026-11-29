import {
  reelMediaOf,
  reelSceneData,
  type Format,
  type ImageAsset,
  type ReelPlan,
  type ReelScene,
  type ReelWord,
} from '@motionpop/schemas';

/**
 * In-memory cache of the single hero scene needed to render an actual video frame thumbnail for
 * Reel-based motion-graphic projects (and custom hero scenes on talking-head reels).
 *
 * Populated opportunistically inside `summarise()` (IndexedDB) and `summaryFromDoc()` (Firestore
 * `bodyJson`), so dashboard cards render real frames with zero extra database reads.
 */
export interface ReelPosterEntry {
  updatedAt: number;
  format: Format;
  /** `full`: full-stage motion graphic / voiceover reel; `custom-graphic`: right pane of a video reel. */
  mode: 'full' | 'custom-graphic';
  /** Single-scene `ReelPlan` shifted to `0..durationMs`, captions off, notes stripped. */
  plan: ReelPlan;
  durationMs: number;
  /** Settled keyframe timestamp within `0..durationMs` for the frozen thumbnail. */
  seekMs: number;
  /** Words overlapping the hero scene, shifted to `0..durationMs`. */
  words: ReelWord[];
  /** Only the image assets referenced by the hero scene. */
  assets: ImageAsset[];
}

const MAX_ENTRIES = 64;
const cache = new Map<string, ReelPosterEntry>();

function pickHeroScene(scenes: readonly ReelScene[]): ReelScene | undefined {
  return (
    scenes.find((s) => s.content.template === 'custom') ??
    scenes.find((s) => s.content.template !== 'none' && s.content.template !== 'clip') ??
    scenes[0]
  );
}

/** Chooses a visually settled moment inside `[0, dur]` (past entrance animations, before exit). */
export function posterSeekMs(scene: ReelScene, dur: number): number {
  const safeDur = Math.max(400, dur);
  const low = Math.round(safeDur * 0.45);
  const high = Math.round(safeDur * 0.85);
  if (scene.content.template === 'custom' && typeof scene.content.keyMomentMs === 'number') {
    if (scene.content.keyMomentMs >= 150) {
      return Math.min(high, Math.max(low, Math.round(scene.content.keyMomentMs)));
    }
  }
  return Math.round(safeDur * 0.62);
}

export function buildReelPosterEntry(opts: {
  updatedAt: number;
  format: Format;
  reel: ReelPlan;
  hasVideo: boolean;
  words?: readonly { text: string; startMs: number; endMs: number }[];
  assets?: readonly ImageAsset[];
}): ReelPosterEntry | null {
  const { reel, hasVideo } = opts;
  if (!reel.scenes || reel.scenes.length === 0) return null;
  const hero = pickHeroScene(reel.scenes);
  if (!hero) return null;

  // Talking-head reels use real speaker frames + ReelGraphicMini for built-in templates,
  // and only need live iframe rendering when the hero scene is a bespoke `custom` graphic.
  if (hasVideo && hero.content.template !== 'custom') return null;

  const dur = Math.max(1000, hero.endMs - hero.startMs);
  const cleanHero = reelSceneData(hero);
  const shiftedScene: ReelScene = {
    ...cleanHero,
    startMs: 0,
    endMs: dur,
    layout: hasVideo ? cleanHero.layout : 'full',
    carry: undefined,
  };

  const plan: ReelPlan = {
    v: 1,
    look: reel.look,
    focus: reel.focus ?? { x: 0.5, y: 0.32 },
    captions: false,
    ...(reel.theme ? { theme: reel.theme } : {}),
    ...(reel.graphicOnly ? { graphicOnly: true } : {}),
    scenes: [shiftedScene],
  };

  const shiftedWords: ReelWord[] = (opts.words ?? [])
    .filter((w) => w.startMs >= hero.startMs && w.startMs < hero.endMs)
    .map((w) => ({
      text: w.text,
      startMs: Math.max(0, w.startMs - hero.startMs),
      endMs: Math.max(0, Math.min(dur, w.endMs - hero.startMs)),
    }));

  const wantedIds = new Set(
    reelMediaOf({ scenes: [shiftedScene] })
      .map((m) => m.asset)
      .filter((id): id is string => Boolean(id)),
  );
  const assets = (opts.assets ?? []).filter((a) => wantedIds.has(a.id));

  return {
    updatedAt: opts.updatedAt,
    format: opts.format,
    mode: hasVideo ? 'custom-graphic' : 'full',
    plan,
    durationMs: dur,
    seekMs: posterSeekMs(hero, dur),
    words: shiftedWords,
    assets,
  };
}

/** Extracts a `ReelPosterEntry` from a parsed Firestore `bodyJson` object (no extra reads). */
export function buildReelPosterFromBody(
  body: unknown,
  format: Format,
  updatedAt: number,
): ReelPosterEntry | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const reel = typeof b.reel === 'object' && b.reel !== null ? (b.reel as ReelPlan) : null;
  if (!reel || !Array.isArray(reel.scenes) || reel.scenes.length === 0) return null;
  const video = typeof b.video === 'object' && b.video !== null ? (b.video as { src?: unknown }) : null;
  const hasVideo = Boolean(video && typeof video.src === 'string');
  const assets = Array.isArray(b.assets) ? (b.assets as ImageAsset[]) : undefined;
  return buildReelPosterEntry({ updatedAt, format, reel, hasVideo, assets });
}

export function cacheReelPoster(id: string, entry: ReelPosterEntry): void {
  const prev = cache.get(id);
  if (prev && prev.updatedAt > entry.updatedAt) return;
  if (cache.has(id)) cache.delete(id);
  cache.set(id, entry);
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
    else break;
  }
}

export function getReelPoster(id: string): ReelPosterEntry | null {
  return cache.get(id) ?? null;
}

export function clearReelPosterCache(): void {
  cache.clear();
}
