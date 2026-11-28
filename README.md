<div align="center">

# motionpop

**Bring your voice. We'll bring the motion.**

Open-source AI video editor and deterministic motion-graphics studio powered by hybrid on-device + cloud AI.

[![Live App](https://img.shields.io/badge/Live_App-motionpop.app-00C48C?style=for-the-badge)](https://motionpop.app)
[![Interactive Walkthrough](https://img.shields.io/badge/How_It_Works-%2Fhow--it--works-6C5CE7?style=for-the-badge)](https://motionpop.app/how-it-works)
[![CI](https://github.com/AbhinavJawle/motionpop/actions/workflows/ci.yml/badge.svg?style=for-the-badge)](https://github.com/AbhinavJawle/motionpop/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg?style=for-the-badge)](LICENSE)

[Product Tour](#inside-the-studio) · [How It Works](#how-it-works) · [Hybrid AI](#hybrid-ai--architecture) · [Try Gemini Nano](#try-on-device-gemini-nano) · [Quickstart](#quickstart) · [Codebase Map](#architecture--verification-reference)

</div>

<br />

![Motionpop Studio Editor showing Pip AI co-director, live On-Device Gemini Nano status pill, Draw-a-Note surgical editing on a 16:9 motion graphic, free on-device quick edit inspector, and word-synced multi-track timeline](docs/assets/screenshots/editor-studio.jpg)

Drop raw talking-head footage, a voiceover, or a script into the browser. **Motionpop** transcribes and cuts dead air and bad takes locally, directs deterministic HTML/SVG motion graphics synced to every spoken word, runs everyday edits free on **Chrome Gemini Nano** (even offline), and exports frame-accurate **1080p MP4s** and **transparent alpha WebM overlays**.

---

## See It in Action

| Draw-a-Note · Circle one element to edit (`0` credits) | On-Device Chrome Gemini Nano (`0` credits · offline) |
| :---: | :---: |
| ![Draw-a-Note surgical edit on a motion graphic frame](docs/assets/gifs/draw-a-note.gif) | ![On-device Chrome Gemini Nano running locally in the editor](docs/assets/gifs/gemini-nano-on-device.gif) |
| *Circle any title, stat, or badge on the canvas to patch just that element with 1-click undo.* | *Quick studio edits run locally via Firebase AI Logic + Chrome Gemini Nano with live `on_device` telemetry.* |

---

## Inside the Studio

| Talking-Head Reel Editor (`9:16`) | Multi-Modal Intake (`/start`) |
| :---: | :---: |
| ![Talking-Head Reel Editor with Pip assistant, split-screen preview, and auto-cut timeline](apps/web/public/landing/editor-reel.jpg) | ![Start screen for recording voice, uploading multi-file footage, or pasting a script](docs/assets/screenshots/start.jpg) |
| *Auto-cuts silence and retakes non-destructively, then directs split-screen motion scenes synced to every word.* | *Record live, drop talking-head video + B-roll + screenshots together, or start straight from a script.* |

| Director Recipes (`/recipes`) | Editable `SKILL.md` Playbook (`/skills`) |
| :---: | :---: |
| ![Director Recipes page showing 8 built-in Markdown playbooks](docs/assets/screenshots/recipes.jpg) | ![Director Skills library with 32 built-in and open-source skills plus custom import](docs/assets/screenshots/skills.jpg) |
| *8 built-in recipes control pacing, layout, and tone before a single scene is built—plus custom on-device recipes.* | *Inspect, fork, or import `SKILL.md` motion rules from GitHub with automatic Firestore account sync.* |

| Studio Home & Live On-Device Status (`/dashboard`) | Hybrid AI, Ollama & BYOK Settings (`/settings`) |
| :---: | :---: |
| ![Studio dashboard showing live On-Device Gemini Nano Ready bar and quick intake](docs/assets/screenshots/dashboard.jpg) | ![AI and Models settings showing Chrome Gemini Nano, Ollama, LM Studio, and Gemini BYOK](docs/assets/screenshots/settings-ai.jpg) |
| *Always-visible local model readiness right at the top—zero guesswork on what runs locally vs. in the cloud.* | *Use Chrome Gemini Nano by default, connect local Ollama / LM Studio models, or bring your own Gemini API key.* |

---

## How It Works

1. **Browser-first auto-cut & word sync.** Whisper runs locally in a WebGPU/WASM worker alongside a 10 ms speech-energy map and LCS retake detection—trimming pauses, stutters, and repeated takes before anything hits a server.
2. **Hybrid on-device + cloud AI.** Small, frequent edits run on **Chrome Gemini Nano** via **Firebase AI Logic** at `0` credits. Heavy creative lifts (custom scenes, full directing, TTS voiceovers, 1K art, Lyria 2 music) route to cloud Gemini. Cost chips (`⚡ free · on-device` vs. `☁️ N credits`) are always shown upfront.
3. **Deterministic motion, zero GSAP.** Every graphic compiles to pure `seek(tMs)` HTML/SVG for **HyperFrames**. What you scrub in the sandboxed browser preview matches the Cloud Run 1080p MP4 / alpha WebM export within **`≤ 1.02%` pixel diff**.
4. **Surgical editing with Draw-a-Note & Pip.** Circle a single element on any frame to change only that element, or ask **Pip** to re-direct scenes, adjust captions, or add sound effects—all backed by a **200-step undo/redo** stack.
5. **Real media & procedural audio.** Built-in resolvers pull CC0/CC-BY media (Pixabay, Pexels, Wikimedia, Openverse), sanitized brand icons, offline Natural Earth maps, optional headless web captures, and a 14-take Web Audio SFX synthesizer.

New accounts start with **15 free cloud credits** (no card required). All 11 Gemini Nano tasks, local Whisper transcription, auto-cut, and 1080p MP4/WebM exports cost **`0` credits**.

---

## Hybrid AI & Architecture

Every AI call flows through one typed router ([`packages/ai/src/router.ts`](packages/ai/src/router.ts)) backed by **Firebase AI Logic** (`AgentPlatformBackend("global")` + limited-use App Check tokens):

![Motionpop High-Level System Architecture](docs/assets/diagrams/01-high-level-architecture.png)

| Tier | Runtime | What Runs Here |
| --- | --- | --- |
| **⚡ On-Device** (`0` credits · offline) | **Chrome Gemini Nano** via `firebase/ai` (`ONLY_ON_DEVICE` / `PREFER_ON_DEVICE`) | **11 everyday studio tasks** — quick edits, surgical Draw-a-Note fixes (including multimodal JPEG crops), Pip quick commands, offline 8-template reel drafting, slot detection, auto-fill, and setup/recipe recommendations. |
| **☁️ Cloud Frontier** (`ONLY_IN_CLOUD`) | **Gemini 4 Neon**, **3.5 Flash-Lite**, **3.8 Flash TTS**, **Nano Banana 2.1**, **Vertex AI Lyria 2** | Custom HTML/SVG scene composition, 21-template reel directing, multi-step Pip plans, B-roll indexing, natural voiceovers, 1K illustrations/cutouts, and looping soundtracks. |
| **🔁 Fallback & Local LLMs** | **Firebase AI Logic** + optional **Ollama / LM Studio / BYOK** | Safari, Firefox, and Incognito fall back to Cloud Gemini automatically with zero setup. Power users can connect local Ollama / LM Studio servers or a browser-only Gemini key in **Settings › AI & models**. |

<details>
<summary><strong>Deep-dive sequence & verification diagrams</strong> (Hybrid AI · Video Pipeline · Sandbox Parity & 4-Stage QA)</summary>

#### Hybrid AI Routing & Atomic Credit Ledger
![Hybrid AI Routing Sequence](docs/assets/diagrams/02-hybrid-ai-sequence.png)

#### End-to-End Video & Audio Pipeline
![Video Pipeline Sequence](docs/assets/diagrams/03-video-pipeline-sequence.png)

#### Sandboxed Preview Parity & 4-Stage Motion QA Gate
![Sandbox Parity and 4-Stage Verification](docs/assets/diagrams/04-parity-and-verification.png)

</details>

---

## Try On-Device Gemini Nano

Motionpop works in any modern browser with zero API keys. To see the **11 local Gemini Nano tasks** running on-device:

1. Open **Desktop Chrome 148+** (Chrome downloads Gemini Nano once on demand; requires ~22 GB free disk space).
2. *(Optional — enables on-device multimodal JPEG frame notes)* Enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` and relaunch Chrome.
3. Open [`motionpop.app/how-it-works`](https://motionpop.app/how-it-works) (no login required) or **Settings › AI & models** and click **Set up Gemini Nano**.
4. Once status shows **Gemini Nano READY**, click **Test Gemini Nano** to verify a live `inferenceSource: "on_device"` response. On-device actions show the mint `⚡ free · on-device` chip and continue working offline.

---

## Quickstart

**Prerequisites:** Node `24+` and pnpm `11+` (Java 21 + `ffmpeg` for Firebase Emulators or local render/E2E suites).

```bash
pnpm install
cp .env.example apps/web/.env.local
pnpm dev
```

Open `http://localhost:3000`.

### Test & Verification Commands

```bash
pnpm typecheck                            # Strict TypeScript check across all workspaces
pnpm lint && pnpm format:check            # ESLint + Prettier
pnpm test                                 # Vitest unit + fast-check property tests
pnpm --filter @motionpop/web test:rules   # Firestore & Storage security rules on emulators
pnpm motion:check big-number              # Visual layout, contrast & 3-format still checks
pnpm --filter @motionpop/web e2e          # Playwright end-to-end suite
pnpm build                                # Full production build (motion runtime + Next.js)
```

---

## Architecture & Verification Reference

Concise map of the codebase, infrastructure, specs, and automated checks for contributors and automated reviewers.

### System & Stack Facts

| Dimension | Implementation & Verifiable Proof |
| --- | --- |
| **Live Deployment** | [`https://motionpop.app`](https://motionpop.app) · Interactive architecture & live Nano probe (no login): [`/how-it-works`](https://motionpop.app/how-it-works) |
| **Web Stack** | Next.js 16 (App Router), React 19, TypeScript 6 (strict), Tailwind CSS 4, Motion, Zustand + Immer (200-step undo), Zod 4 |
| **Firebase Platform (7 Products)** | **AI Logic** (`firebase@13.3.0`) · **App Check** (reCAPTCHA Enterprise + `useLimitedUseAppCheckTokens: true`) · **Authentication** (Google + Email/Password) · **Cloud Firestore** (projects, `community_skills` + `users/{uid}/skills`, AI telemetry, server-only atomic credit ledger with `allow write: if false`) · **Cloud Storage** (per-UID media + public `/s/...` shares) · **Remote Config** (live routing overrides, Nano thresholds, active models, kill switch) · **App Hosting** ([`apps/web/apphosting.yaml`](apps/web/apphosting.yaml)) |
| **Motion & Render Engine** | Pure `seek(tMs)` runtime ([`packages/motion/`](packages/motion/)) · 21 reel templates, 6 Film Kit archetypes, 9 explainer scenes, 11 studio looks (`16:9`, `9:16`, `1:1`) · `@hyperframes/player` opaque sandbox in browser · `@hyperframes/producer` + FFmpeg on Cloud Run Jobs (`services/render/`) · **`≤ 1.02%` preview-vs-export pixel diff** |
| **4-Stage Motion QA Gate** | Static code lint → `@hyperframes/lint` → opaque iframe DOM inspection → Vision QA self-repair (max 2 rounds, auto-refund on failure) |
| **Spec-Driven Engineering (`.kiro/`)** | **49 EARS specs** ([`.kiro/specs/`](.kiro/specs/)), **21 steering rules** ([`.kiro/steering/`](.kiro/steering/)), **3 custom agents** (`motionpop-builder`, `motion-qa`, `spec-reviewer` in [`.kiro/agents/`](.kiro/agents/)), hooks ([`.kiro/hooks/`](.kiro/hooks/)), MCP config ([`.kiro/settings/`](.kiro/settings/)), **15 agent skills** ([`.kiro/skills/`](.kiro/skills/)) |
| **Automated Test & Security Suite** | **415 test files** (Vitest, `fast-check` property-based fuzzing, Firebase Emulator rules tests, visual still checks, Playwright E2E) + Gitleaks secret scanning in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) + DNS-pinned SSRF guard for web captures |

### Key Source Files

| Subsystem | Source Path(s) |
| --- | --- |
| Firebase client, AI Logic & limited-use App Check | [`apps/web/lib/firebase/client.ts`](apps/web/lib/firebase/client.ts) |
| Hybrid `InferenceMode`, `inferenceSource`, TTS & Image | [`packages/ai/src/providers/firebase.ts`](packages/ai/src/providers/firebase.ts) · [`packages/ai/src/speech.ts`](packages/ai/src/speech.ts) · [`packages/ai/src/image.ts`](packages/ai/src/image.ts) |
| Typed Hybrid AI router & offline Nano fallback | [`packages/ai/src/router.ts`](packages/ai/src/router.ts) · [`apps/web/lib/ai/router-client.ts`](apps/web/lib/ai/router-client.ts) |
| Surgical Draw-a-Note & sandboxed iframe hit-test | [`packages/ai/src/reel/note-local.ts`](packages/ai/src/reel/note-local.ts) · [`packages/motion/src/reel/custom.ts`](packages/motion/src/reel/custom.ts) |
| Remote Config, server auth & atomic credit ledger | [`packages/schemas/src/config.ts`](packages/schemas/src/config.ts) · [`apps/web/lib/firebase/verify.server.ts`](apps/web/lib/firebase/verify.server.ts) · [`services/render/src/store/ledger.ts`](services/render/src/store/ledger.ts) |
| Security rules & Cloud Run / App Hosting deploy | [`firestore.rules`](firestore.rules) · [`storage.rules`](storage.rules) · [`apps/web/apphosting.yaml`](apps/web/apphosting.yaml) · [`services/render/deploy.sh`](services/render/deploy.sh) |
| Director skills, recipes & engineering logs | [`skills/`](skills/) · [`DEV_LOG.md`](DEV_LOG.md) · [`KIRO_LOG.md`](KIRO_LOG.md) · [`docs/decisions.md`](docs/decisions.md) · [`docs/third-party.md`](docs/third-party.md) |

<details>
<summary><strong>Complete 11-Task On-Device Nano Matrix & Workspace Layout</strong></summary>

#### On-Device Chrome Gemini Nano Tasks (`0` Credits)
- **Reel Engine (5):** `setup.recommend`, `reel.note.local`, `pip.quick`, `reel.draft` (8 offline templates), `recipe.resolve`
- **Slot Engine (6):** `edit.patch`, `note.fix` (multimodal JPEG crop), `component.fill` (background auto-fill), `slots.detect` (chunked `≤ 400` words via Remote Config), `direct.plan`, `prompt.prefill`

#### Monorepo Layout

```text
apps/web/          Next.js 16 app (landing, /how-it-works, /pricing, dashboard, start, editor, recipes, skills, styles, settings)
packages/schemas/  Shared Zod 4 schemas (browser, Next.js API routes, Cloud Run worker)
packages/motion/   Deterministic seek(tMs) runtime, 21 reel templates, 6 Film Kit archetypes, 9 explainer scenes, 11 looks, HyperFrames compiler, procedural SFX
packages/ai/       Firebase AI Logic hybrid router, 20+ AI tasks (11 on-device Nano), 16 curated open-source skills, schema guards, Lyria 2, Ollama/BYOK
services/render/   Cloud Run Jobs render worker (@hyperframes/producer + FFmpeg parity compositor) & server-only Firestore credit ledger
skills/            8 built-in Reel Director Recipes & 8 Motion-Graphic Slot Skills (SKILL.md)
.kiro/             49 EARS specs, 21 steering docs, 3 custom agents, hooks, MCP settings, and 15 agent skills
docs/              Product screenshots, GIFs, architecture diagrams, plan, decision log, and third-party attribution
```

</details>

---

## License

Licensed under the **Apache License 2.0**. See [`LICENSE`](LICENSE) for details.
