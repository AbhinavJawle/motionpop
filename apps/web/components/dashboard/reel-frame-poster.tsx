'use client';

import {
  customFrame,
  mountReel,
  reelCustomScene,
  stageSizeForFormat,
  type ReelHandle,
  type ReelImage,
} from '@motionpop/motion/reel';
import { reelMediaOf, type ImageAsset } from '@motionpop/schemas';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { getImage } from '@/lib/images/image-store';
import {
  buildReelPosterEntry,
  cacheReelPoster,
  getReelPoster,
  type ReelPosterEntry,
} from '@/lib/projects/reel-poster-cache';
import { customPictures, loadReelCustomAssets } from '@/lib/reel/custom-assets';

let fontsPromise: Promise<void> | null = null;
const customPicCache = new Map<string, ReelImage>();

async function cachedCustomPictures(
  ids: readonly string[],
  assets: readonly ImageAsset[],
): Promise<Record<string, ReelImage>> {
  const out: Record<string, ReelImage> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const a = assets.find((x) => x.id === id && x.status === 'ready');
    if (!a?.src) continue;
    const hit = customPicCache.get(`${id}|${a.src}`);
    if (hit) out[id] = hit;
    else missing.push(id);
  }
  if (missing.length > 0) {
    const loaded = await customPictures(missing, assets);
    for (const [id, pic] of Object.entries(loaded)) {
      const a = assets.find((x) => x.id === id);
      if (a?.src) customPicCache.set(`${id}|${a.src}`, pic);
      out[id] = pic;
    }
  }
  return out;
}

function ensureReelFonts(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  fontsPromise ??= new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 1500);
    const existing = document.querySelector<HTMLLinkElement>(
      'link[rel="stylesheet"][href="/api/composition/reel-fonts"]',
    );
    if (existing) {
      finish();
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/api/composition/reel-fonts';
    link.onload = finish;
    link.onerror = finish;
    document.head.append(link);
  });
  return fontsPromise;
}

function useReelPosterEntry(
  projectId: string | undefined,
  updatedAt: number | undefined,
  expectedMode: 'full' | 'custom-graphic',
  allowLoad: boolean,
): ReelPosterEntry | null {
  const cached = projectId ? getReelPoster(projectId) : null;
  const freshCache =
    cached && cached.mode === expectedMode && (updatedAt === undefined || cached.updatedAt >= updatedAt)
      ? cached
      : null;

  const [loaded, setLoaded] = useState<{
    key: string;
    entry: ReelPosterEntry | null;
  } | null>(null);
  const loadKey = `${projectId ?? ''}|${updatedAt ?? ''}|${expectedMode}`;

  useEffect(() => {
    if (!projectId || freshCache || !allowLoad) return;
    let cancelled = false;
    void (async () => {
      try {
        const { projectLibrary } = await import('@/lib/projects/use-project-list');
        const res = await projectLibrary().load(projectId);
        if (cancelled) return;
        if (!res.ok || !res.project.reel || res.project.reel.scenes.length === 0) {
          setLoaded({ key: loadKey, entry: null });
          return;
        }
        const entry = buildReelPosterEntry({
          updatedAt: res.project.updatedAt,
          format: res.project.format,
          reel: res.project.reel,
          hasVideo: Boolean(res.project.video),
          words: res.project.transcript.words,
          assets: res.project.assets,
        });
        if (entry) cacheReelPoster(projectId, entry);
        setLoaded({
          key: loadKey,
          entry: entry && entry.mode === expectedMode ? entry : null,
        });
      } catch {
        if (!cancelled) setLoaded({ key: loadKey, entry: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, freshCache, allowLoad, expectedMode, loadKey]);

  if (freshCache) return freshCache;
  if (loaded?.key === loadKey) return loaded.entry;
  return null;
}

/**
 * Renders a real, frozen video frame of a Reel-based motion graphic (or custom hero scene on a
 * talking-head reel) using the exact same `mountReel` / sandboxed `customFrame` engine as the
 * editor & export. Overlays smoothly once drawn; falls back cleanly to the underlying poster on
 * error or while loading.
 */
export function ReelFramePoster({
  projectId,
  updatedAt,
  mode,
  allowLoad,
  fallbackBg,
  className,
}: {
  projectId: string | undefined;
  updatedAt: number | undefined;
  mode: 'full' | 'custom-graphic';
  allowLoad: boolean;
  fallbackBg: string;
  className?: string;
}) {
  const entry = useReelPosterEntry(projectId, updatedAt, mode, allowLoad);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(
    () => typeof window === 'undefined' || typeof IntersectionObserver === 'undefined',
  );
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [drawnState, setDrawnState] = useState<{ key: string; ready: boolean } | null>(null);
  const [customDims, setCustomDims] = useState<{ key: string; w: number; h: number } | null>(null);

  const hero = entry?.plan.scenes[0];
  const renderKey = useMemo(() => {
    if (!entry || !hero) return '';
    return `${projectId ?? ''}|${entry.updatedAt}|${entry.mode}|${entry.format}|${hero.id}|${hero.content.template}`;
  }, [entry, hero, projectId]);

  // Lazy-mount only when the card scrolls near the viewport.
  useEffect(() => {
    if (visible || !entry) return;
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible, entry]);

  // Measure the thumbnail box so the logical stage scales cleanly into any card size.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let alive = true;
    const measure = () => {
      if (!alive) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    if (typeof ResizeObserver === 'undefined') {
      const raf = requestAnimationFrame(measure);
      return () => {
        alive = false;
        cancelAnimationFrame(raf);
      };
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, [entry]);

  // Mount the single hero scene once visible and seek to its settled key moment.
  useEffect(() => {
    const host = hostRef.current;
    if (!visible || !entry || !hero || !host || !renderKey) return;

    let cancelled = false;
    let handle: ReelHandle | null = null;
    let frame: ReturnType<typeof customFrame> | null = null;
    const blobUrls: string[] = [];

    void (async () => {
      try {
        await ensureReelFonts();
        if (cancelled) return;

        const isCustom = hero.content.template === 'custom';
        const assetIds = [
          ...new Set(
            reelMediaOf(entry.plan)
              .map((m) => m.asset)
              .filter((id): id is string => Boolean(id)),
          ),
        ];

        const [customAssets, customImages] = isCustom
          ? await Promise.all([
              loadReelCustomAssets(),
              cachedCustomPictures(assetIds, entry.assets),
            ])
          : [null, {} as Record<string, ReelImage>];
        if (cancelled) return;
        if (isCustom && !customAssets) return;

        // Resolve non-custom template pictures as object URLs when needed.
        const images: Record<string, ReelImage> = {};
        if (!isCustom && assetIds.length > 0) {
          for (const id of assetIds) {
            const a = entry.assets.find((x) => x.id === id && x.status === 'ready');
            const blob = a?.src ? await getImage(a.src).catch(() => null) : null;
            if (cancelled) return;
            if (a && blob) {
              const url = URL.createObjectURL(blob);
              blobUrls.push(url);
              images[id] = { src: url, w: a.width ?? 1024, h: a.height ?? 1024 };
            }
          }
        }

        host.replaceChildren();

        if (entry.mode === 'custom-graphic' && isCustom && customAssets) {
          const sc = reelCustomScene({
            look: entry.plan.look,
            theme: entry.plan.theme,
            format: entry.format,
            noVideo: false,
            captions: false,
            scene: hero,
            words: entry.words,
            pictures: customImages,
          });
          if (!sc || cancelled) return;
          setCustomDims({ key: renderKey, w: sc.width, h: sc.height });
          frame = customFrame({
            doc: host.ownerDocument,
            scene: sc,
            assets: customAssets,
            startMs: 0,
            sandbox: true,
            timeoutMs: 6000,
          });
          host.append(frame.el);
          frame.seek(entry.seekMs);
          await frame.ready;
          if (cancelled) return;
          frame.seek(entry.seekMs);
          await frame.drawn();
          if (cancelled) return;
          if (!frame.error()) {
            setDrawnState({ key: renderKey, ready: true });
          }
          return;
        }

        handle = mountReel(
          host,
          {
            plan: entry.plan,
            words: entry.words,
            durationMs: entry.durationMs,
            format: entry.format,
            images,
            ...(customAssets
              ? { custom: customAssets, customImages, customSandbox: true }
              : {}),
            cuts: [],
          },
          [],
        );
        handle.seek(entry.seekMs);
        await handle.ready;
        if (cancelled) return;
        handle.seek(entry.seekMs);
        await handle.drawn();
        if (cancelled) return;
        if (handle.customErrors().length === 0) {
          setDrawnState({ key: renderKey, ready: true });
        }
      } catch {
        // Keep the underlying fallback poster visible if rendering fails.
      }
    })();

    return () => {
      cancelled = true;
      handle?.destroy();
      frame?.destroy();
      host.replaceChildren();
      for (const u of blobUrls) URL.revokeObjectURL(u);
    };
  }, [visible, entry, hero, renderKey]);

  const stage = useMemo(() => {
    if (!entry) return { w: 1280, h: 720 };
    if (entry.mode === 'custom-graphic' && customDims?.key === renderKey) {
      return { w: customDims.w, h: customDims.h };
    }
    return stageSizeForFormat(entry.format);
  }, [entry, customDims, renderKey]);

  const scale = useMemo(() => {
    if (box.w <= 0 || box.h <= 0) return 0;
    const boxRatio = box.w / box.h;
    const stageRatio = stage.w / stage.h;
    // Cover when aspect ratios nearly match (prevents sub-pixel hairline gaps on 16:9 cards);
    // contain for vertical/square graphics inside 16:9 cards so nothing gets cropped.
    if (Math.abs(boxRatio - stageRatio) < 0.08) {
      return Math.max(box.w / stage.w, box.h / stage.h);
    }
    return Math.min(box.w / stage.w, box.h / stage.h);
  }, [box.w, box.h, stage.w, stage.h]);
  const offsetX = scale > 0 ? (box.w - stage.w * scale) / 2 : 0;
  const offsetY = scale > 0 ? (box.h - stage.h * scale) / 2 : 0;
  const drawn = drawnState?.key === renderKey && drawnState.ready && scale > 0;

  if (!entry) return null;

  return (
    <div
      ref={wrapRef}
      data-testid="reel-frame-poster"
      data-drawn={drawn ? 'true' : 'false'}
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-0 overflow-hidden select-none transition-opacity duration-200',
        drawn ? 'opacity-100' : 'opacity-0',
        className,
      )}
      style={{ backgroundColor: fallbackBg }}
    >
      <div
        ref={hostRef}
        style={{
          position: 'absolute',
          left: `${offsetX}px`,
          top: `${offsetY}px`,
          width: `${stage.w}px`,
          height: `${stage.h}px`,
          transform: scale > 0 ? `scale(${scale})` : 'scale(0.001)',
          transformOrigin: 'top left',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
