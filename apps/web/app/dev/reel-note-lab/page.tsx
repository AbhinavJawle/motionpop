'use client';

import type { Router, RunResult, TaskDef } from '@motionpop/ai';
import { mountReel, type ReelHandle } from '@motionpop/motion/reel';
import { fixtureProject } from '@motionpop/motion/testing/project-fixture';
import { EditorProjectSchema, reelSceneData, type ReelPlan } from '@motionpop/schemas';
import { useEffect, useRef } from 'react';
import type { Route } from '@/lib/ai/route';
import { addReelNote } from '@/lib/commands';
import { cropRect, hitRegionOf, regionOf, type NoteShape } from '@/lib/notes/geometry';
import { loadReelCustomAssets } from '@/lib/reel/custom-assets';
import { runReelNoteFix } from '@/lib/reel/note-fix';
import { lookAtReel } from '@/lib/reel/use-reel-note-fix';
import { editorStore } from '@/lib/stores/editor';

/**
 * Dev-only lab for Draw-a-Note on reels (hidden in production by app/dev/layout). Mounts the real
 * reel engine (built-in scenes + one sandboxed AI-written `custom` scene) into a scaled
 * `[data-reel-stage]`, loads the reel into the real editor store, and exposes `window.__reelLab`
 * so a browser session can run the real `lookAtReel` → `runReelNoteFix` → commands → undo path.
 * The on-device model is replaced by a scripted answer (`nano`), so this checks everything around
 * Gemini Nano, not Nano itself.
 */

const CUSTOM_HTML =
  '<div class="scene"><p class="kicker">INSIDE STORY</p>' +
  '<svg class="spark" viewBox="0 0 48 48" width="56" height="56"><polygon points="24,4 30,18 44,24 30,30 24,44 18,30 4,24 18,18" fill="currentColor" stroke="currentColor" stroke-width="2"/></svg>' +
  '<h1>Inside the <em>White</em> House</h1>' +
  '<div class="stat"><span class="count">0%</span><span class="unit">of rooms restored</span></div>' +
  '<div class="badges"><span class="pill"><svg viewBox="0 0 16 16" width="14" height="14" style="vertical-align:-2px;margin-right:6px"><circle cx="8" cy="8" r="6" fill="currentColor"/></svg>SOUTH PORTICO</span><span class="pill">EST. 1800</span></div>' +
  '<svg class="map" viewBox="0 0 200 60" width="420" height="126"><rect x="2" y="2" width="196" height="56" rx="8" fill="none" stroke="currentColor" stroke-width="2"/>' +
  '<text x="100" y="38" text-anchor="middle" font-size="20" fill="currentColor">WEST WING</text></svg></div>';

const CUSTOM_CSS =
  '.scene{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:calc(var(--u)*3.5);color:var(--ink);background:var(--bg);font-family:var(--body);text-align:center}' +
  '.kicker{font-size:calc(var(--u)*3.4);letter-spacing:.2em;color:var(--muted);margin:0}' +
  '.spark{color:var(--accent);flex:none}' +
  'h1{font-family:var(--display);font-size:calc(var(--u)*9);font-weight:800;margin:0;line-height:1}' +
  '.stat{display:flex;flex-direction:column;align-items:center}.count{font-size:calc(var(--u)*15);font-weight:700;color:var(--accent)}' +
  '.unit{font-size:calc(var(--u)*3.6)}.badges{display:flex;gap:calc(var(--u)*2)}' +
  '.pill{display:inline-flex;align-items:center;border:2px solid var(--ink);border-radius:999px;padding:calc(var(--u)*1) calc(var(--u)*3);font-size:calc(var(--u)*3.4)}';

const CUSTOM_SCRIPT =
  "const c = root.querySelector('.count');\n" +
  'return { seek(t) { const k = Math.min(1, Math.max(0, t / 1200)); c.textContent = Math.round(40 * k) + "%"; } };';

const PLAN: ReelPlan = {
  v: 1,
  look: 'mono',
  focus: { x: 0.5, y: 0.32 },
  captions: false,
  scenes: [
    {
      id: 's1',
      startMs: 0,
      endMs: 4000,
      layout: 'split',
      tag: 'TOOLS',
      content: { template: 'headline', kicker: 'NEW', title: 'Ship faster with AI', sub: 'Zero setup needed' },
    },
    {
      id: 's2',
      startMs: 4000,
      endMs: 8000,
      layout: 'split',
      content: { template: 'counter', value: 40, decimals: 0, prefix: '', suffix: '%', label: 'Faster edits', kicker: 'RESULT' },
    },
    {
      id: 's3',
      startMs: 8000,
      endMs: 12000,
      layout: 'full',
      content: {
        template: 'custom',
        title: 'Inside the White House',
        brief: 'editorial callout with a stat and two badges',
        html: CUSTOM_HTML,
        css: CUSTOM_CSS,
        script: CUSTOM_SCRIPT,
      },
    },
    {
      id: 's4',
      startMs: 12000,
      endMs: 16000,
      layout: 'full',
      content: {
        template: 'list',
        title: 'Daily stack',
        items: [
          { at: 12300, icon: 'check', text: 'Record once' },
          { at: 13000, icon: 'zap', text: 'Edit with notes' },
          { at: 13700, icon: 'rocket', text: 'Ship the reel' },
        ],
      },
    },
  ],
};

const WORDS = 'ship faster with ai forty percent faster edits inside the white house daily stack record once edit with notes ship'.split(' ');
const DEVICE: Route = { kind: 'device', mode: 'ONLY_ON_DEVICE', allowCloud: false };

type NanoAnswer = Record<string, unknown> | 'throw';

function scriptedNano(answer: NanoAnswer, seen: unknown[]): Router {
  return {
    async run<I, O>(task: TaskDef<I, O>, input: I): Promise<RunResult<O>> {
      seen.push({ task: task.id, input });
      if (answer === 'throw') throw new Error('On-device Gemini Nano is downloadable');
      return {
        output: task.output.parse(answer),
        ranOn: 'device',
        model: 'scripted-nano',
        costCredits: 0,
        latencyMs: 1,
        attempts: 1,
        cached: false,
      };
    },
  };
}

function loadLab() {
  const base = fixtureProject({ slots: [], durationMs: 16000, format: '9:16' });
  editorStore.getState().load(
    EditorProjectSchema.parse({
      ...base,
      id: 'reel-note-lab',
      transcript: {
        ...base.transcript,
        words: WORDS.map((text, i) => ({
          i,
          text,
          startMs: 100 + i * 800,
          endMs: 100 + i * 800 + 600,
          conf: 0.9,
          filler: false,
        })),
      },
      reel: PLAN,
    }),
  );
}

export default function ReelNoteLabPage() {
  const hostRef = useRef<HTMLDivElement>(null);
  const handle = useRef<ReelHandle | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let assets: Awaited<ReturnType<typeof loadReelCustomAssets>> = null;
    let seq = 0;
    loadLab();

    const mount = () => {
      const p = editorStore.getState().project;
      if (!p?.reel || cancelled) return;
      handle.current?.destroy();
      host.replaceChildren();
      handle.current = mountReel(host, {
        plan: p.reel,
        words: p.transcript.words.map((w) => ({ text: w.text, startMs: w.startMs, endMs: w.endMs })),
        durationMs: 16000,
        format: '9:16',
        ...(assets ? { custom: assets, customSandbox: true } : {}),
      });
      const h = handle.current;
      const n = ++seq;
      void h.ready.then(() => {
        if (n === seq) h.seek(editorStore.getState().playheadMs);
      });
    };

    void Promise.all([
      loadReelCustomAssets(),
      fetch('/api/composition/reel-fonts')
        .then((r) => (r.ok ? r.text() : ''))
        .then((cssText) => {
          if (!cssText || document.getElementById('reel-lab-fonts')) return;
          const st = document.createElement('style');
          st.id = 'reel-lab-fonts';
          st.textContent = cssText;
          document.head.append(st);
          return document.fonts.ready;
        })
        .catch(() => undefined),
    ]).then(([a]) => {
      assets = a;
      mount();
    });
    // Like the editor preview, the engine sees the plan without its frame notes (spec 29).
    const keyOf = (r: ReelPlan | undefined) =>
      r ? JSON.stringify({ ...r, scenes: r.scenes.map(reelSceneData) }) : '';
    let lastKey = keyOf(editorStore.getState().project?.reel);
    const unsub = editorStore.subscribe((s) => {
      const k = keyOf(s.project?.reel);
      if (k !== lastKey) {
        lastKey = k;
        mount();
      }
    });

    const seek = async (ms: number) => {
      editorStore.getState().setPlayhead(ms);
      handle.current?.seek(ms);
      await handle.current?.drawn();
    };
    const sceneAt = (id: string) => editorStore.getState().project?.reel?.scenes.find((s) => s.id === id);
    let noteSeq = 0;

    (window as unknown as { __reelLab?: unknown }).__reelLab = {
      ready: () => handle.current?.ready.then(() => handle.current?.drawn()),
      seek,
      scene: (id: string) => JSON.parse(JSON.stringify(sceneAt(id) ?? null)),
      customErrors: () => handle.current?.customErrors() ?? [],
      /** Real `lookAtReel` on a circle at the scene's midpoint time. */
      look: async (sceneId: string, shape: NoteShape) => {
        const s = sceneAt(sceneId);
        if (!s) return null;
        await seek(Math.round((s.startMs + s.endMs) / 2));
        const region = hitRegionOf(shape, 720 / 1280);
        const crop = cropRect(regionOf(shape, 720 / 1280));
        const seen = await lookAtReel(region, crop, sceneId);
        return { region, target: seen.target, imageBytes: seen.image?.length ?? 0 };
      },
      /** Real `runReelNoteFix` (device route) with a scripted on-device answer. */
      fix: async (sceneId: string, text: string, shape: NoteShape, nano: NanoAnswer) => {
        const s = sceneAt(sceneId);
        if (!s) return null;
        const tMs = Math.round((s.endMs - s.startMs) / 2);
        await seek(s.startMs + tMs);
        const noteId = `lab-${++noteSeq}`;
        editorStore.getState().exec(addReelNote(sceneId, { id: noteId, tMs, shape, text, status: 'open' }));
        const seen: unknown[] = [];
        const outcome = await runReelNoteFix(
          {
            store: editorStore,
            credits: null,
            getRouter: async () => scriptedNano(nano, seen),
            getRouterFor: async () => scriptedNano(nano, seen),
            look: lookAtReel,
          },
          sceneId,
          noteId,
          DEVICE,
        );
        await new Promise((r) => setTimeout(r, 400));
        await handle.current?.drawn();
        return { outcome, sent: seen, scene: JSON.parse(JSON.stringify(sceneAt(sceneId) ?? null)) };
      },
      undo: () => editorStore.getState().undo(),
      reset: async () => {
        loadLab();
        await new Promise((r) => setTimeout(r, 300));
        await handle.current?.ready;
      },
    };

    return () => {
      cancelled = true;
      unsub();
      handle.current?.destroy();
      handle.current = null;
    };
  }, []);

  return (
    <div>
      <p className="mb-4 text-[13px] text-text-2">Reel note lab · window.__reelLab</p>
      <div style={{ position: 'relative', width: 360, height: 640, overflow: 'hidden', background: '#000' }}>
        <div
          ref={hostRef}
          data-reel-stage
          style={{ position: 'absolute', left: 0, top: 0, width: 720, height: 1280, transform: 'scale(0.5)', transformOrigin: '0 0' }}
        />
      </div>
    </div>
  );
}
