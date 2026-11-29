## ⚡ TL;DR (for Judges)

**Motionpop** is an open-source (Apache-2.0) hybrid AI video editor and motion-graphics studio built from scratch for #BuildHybridAI 2026 (Nov 11–30).

- **Try it live:** [motionpop.app](https://motionpop.app) — free to use, no card required (500-credit judge login in Testing Instructions)
- **5-second Nano test (no login):** Open [motionpop.app/how-it-works](https://motionpop.app/how-it-works) in Desktop Chrome and click **Test Gemini Nano**
- **Source & demo chapters:** [GitHub](https://github.com/AbhinavJawle/motionpop) · 0:28 Auto-Cut · 1:17 Pip & Draw-a-Note · 2:19 Offline Nano · 2:32 Firebase Stack

## 💡 Inspiration

I'd been watching AI models get better and better at motion graphics and video editing, and I wanted to build a startup around it for a long time. I just kept hesitating.

I'm not even a creator myself. Still, watching creators edit with AI looked exhausting: a new tool every week, a pile of prompt tricks just to avoid generic AI slop, expensive API bills, and waiting forever to re-render a whole clip just to fix one word.

When `#BuildHybridAI` launched, I finally stopped overthinking. I grabbed a sheet of graph paper and wrote down four bottlenecks in pen:

- *"Frontier API expensive"* — paying cloud fees for tiny text or color tweaks.
- *"Not good quality always"* — video models melt clean typography into uneditable pixels.
- *"Too many connectors + skills"* — five disconnected tools that can't touch your timeline.
- *"Wait 2 hours for each iteration → can't review or preview"* — re-rendering everything for one headline.

Right underneath, I wrote one line that became Motionpop's whole architecture:

> **"Use cheaper models automatically for normal edits. Each timeline block = one user-reviewable motion graphic."**

That's when hybrid AI clicked. **Video editing is mostly tiny tweaks and only a little heavy lifting.** Restyling typography, scaling a counter, hiding a badge, fixing a typo, or updating a stat should happen on your laptop at `$0`, even offline. Cloud models should only wake up for big creative work: directing full scenes, voiceovers, artwork, and soundtracks.

---

## 🚀 What It Does

**In one sentence:** Drop raw talking-head video or a script into Chrome. Motionpop auto-cuts mistakes, syncs editable motion graphics, tweaks them offline with **Chrome Gemini Nano**, and exports 1080p MP4 or transparent WebM.

### ⚡ Chrome Gemini Nano in Action (`0` Credits · `ONLY_ON_DEVICE` · Offline-Capable)

*Both recordings below were captured live in Desktop Chrome running **Firebase AI Logic (`firebase@13.3.0`)** with `InferenceMode.ONLY_ON_DEVICE`, logging `inferenceSource: "on_device"` and `0` credits (notice the live **`On-Device | GEMINI NANO`** status pill and mint **`⚡ free · on-device`** chip).*

| ✏️ Draw-a-Note on Sandboxed `custom` Film Kit Scene — Surgical Typography Restyle (`0` Credits) | 🔍 Draw-a-Note on Built-In `counter` Scene — In-Place Element Scaling (`0` Credits) |
| --- | --- |
| ![Motionpop live Desktop Chrome Gemini Nano demo: On-Device GEMINI NANO active in Kinetic Lime style; user circles only MODULAR TEMPLATES. inside an opaque sandboxed custom Film Kit iframe, sees the mint free on-device chip, prompts "make this text not bold", and Firebase AI Logic ONLY_ON_DEVICE applies scoped CSS font-weight:400 to just that heading at 0 credits while keeping RULE 03, SNAP-LOCKED, REUSABLE, animated circuit diagram, captions, and talking-head speaker untouched](https://raw.githubusercontent.com/AbhinavJawle/motionpop/main/docs/assets/gifs/nano-custom-restyle.gif "On-Device Chrome Gemini Nano surgical restyle inside a sandboxed custom Film Kit iframe — 0 credits, InferenceMode.ONLY_ON_DEVICE") | ![Motionpop live Desktop Chrome Gemini Nano demo: On-Device GEMINI NANO active in Executive Cream look; user circles the 1 / First 3 Sec counter graphic, sees the mint free on-device chip, prompts "make it bigger", and Firebase AI Logic ONLY_ON_DEVICE scales the counter in place at 0 credits with zero re-render and 1-click undo while keeping the retention caption and speaker video card untouched](https://raw.githubusercontent.com/AbhinavJawle/motionpop/main/docs/assets/gifs/nano-scale-edit.gif "On-Device Chrome Gemini Nano in-place scaling on a built-in Executive Cream counter scene — 0 credits, InferenceMode.ONLY_ON_DEVICE") |
| **Prompt:** Circle `MODULAR TEMPLATES.` → `"make this text not bold"`<br>**Result:** `✓ Fixed · Made text regular weight` — only the circled heading switches from ExtraBold (`800`) to Regular (`400`); badges, circuit animation, captions, and speaker stay untouched.<br>**Verification metadata:** `task: reel.note.local` · `mode: InferenceMode.ONLY_ON_DEVICE` · `inferenceSource: "on_device"` · `costCredits: 0` · `offline: true` · `sceneType: custom (sandbox="allow-scripts" iframe)` · `mechanism: token-verified postMessage hit-test (packages/motion/src/reel/custom-entry.ts) + scoped CSS patch (packages/ai/src/reel/note-local.ts)` | **Prompt:** Circle `1 / First 3 Sec` → `"make it bigger"`<br>**Result:** Counter number and italic label enlarge cleanly in place with instant 1-click undo (`Cmd+Z`) and zero timeline re-render; live `retention` caption and speaker card stay locked.<br>**Verification metadata:** `task: reel.note.local` · `mode: InferenceMode.ONLY_ON_DEVICE` · `inferenceSource: "on_device"` · `costCredits: 0` · `offline: true` · `sceneType: built-in counter (Executive Cream look)` · `mechanism: exact drawn-bounds :nth-child hit-test (apps/web/lib/reel/note-look.ts) + scoped scene CSS transform (packages/motion/src/reel/mount.ts)` |

### How a Creator Uses It

1. **Drop footage, record, or paste a script:** Upload a messy take, record in Chrome, or paste a script. **Gemini TTS** generates natural voiceover when needed, while local GPU transcription locks word timestamps.
2. **Auto-cut and word-synced draft:** Motionpop trims dead air and retakes non-destructively, picks a look and recipe on-device, and builds a timeline with captions, procedural SFX, real visuals (stock, logos, live web captures, maps), and motion graphics.
3. **Iterate in seconds:** Regenerate any single scene in ~2–3s, circle elements with **Draw-a-Note** (offline on Nano, or 1-click **"Try in the cloud"** for full redesigns), chat with **Pip**, or swap across 11 looks, 8 recipes, and 16 open-source style packs.
4. **Export anywhere:** Render a frame-accurate 1080p MP4, share a public link, or export a **transparent WebM overlay** for Premiere Pro, DaVinci Resolve, Final Cut, or CapCut.

---

## 📈 Impact & Why Hybrid AI Changes the Math

**Who it helps:** Solo Shorts/Reels/TikTok educators, founders and DevRel engineers shipping explainers, podcasters, and editors who want crisp overlays without hiring freelancers or burning cloud tokens on tiny revisions.

Publishing **30 short-form videos a month** easily means **15–20 polish passes per video** — **500+ iterative edits every month**:

| Workflow (30 Reels/mo) | Speed & Friction | Everyday Tweaks (~500+/mo) | Privacy & Interop |
| --- | --- | --- | --- |
| **Traditional NLE / Freelancer** | 3–5 hrs or $50–$150/video | Manual rework every pass | Local files · native NLE |
| **Cloud-Only AI Video Tool** | Minutes per full re-render | 100% cloud latency & token burn | Breaks offline · flat MP4 |
| **⚡ Motionpop Hybrid** | Auto-cut + ~2–3s scene retry | Everyday edits on **Nano (`$0`)**; cloud for heavy art | **Offline** Nano edits · **transparent WebM** |

**Why Desktop Chrome First (and Ready for Mobile):** Timeline editing needs a wide canvas and direct on-frame drawing. Desktop Chrome is the only zero-install browser running **Gemini Nano**, local GPU transcription, audio cleanup, and a 30 fps player in one tab — while Safari and Firefox already work today via Firebase AI Logic's automatic cloud fallback. Because every AI call routes through **Firebase AI Logic**, bringing companion review and on-device edits to Android and iOS reuses the exact same router.

---

## 🏗️ How I Built It

### 1. System Architecture & Hybrid Inference (`Firebase AI Logic`)

![Motionpop High-Level Architecture](https://raw.githubusercontent.com/AbhinavJawle/motionpop/main/docs/assets/diagrams/01-high-level-architecture.png)
*Four local browser engines paired with Firebase's 7-product cloud stack.*

Every AI call flows through one typed router (`packages/ai/src/router.ts`) backed by **Firebase AI Logic** (`firebase@13.3.0`, `AgentPlatformBackend('global')`, `useLimitedUseAppCheckTokens: true`):

```javascript
// apps/web/lib/firebase/client.ts
const ai = getAI(app, {
  backend: new AgentPlatformBackend('global'),
  useLimitedUseAppCheckTokens: true,
});

// packages/ai/src/providers/firebase.ts
const model = getGenerativeModel(ai, {
  mode: InferenceMode[effectiveMode], // ONLY_ON_DEVICE | PREFER_ON_DEVICE | ONLY_IN_CLOUD
  inCloudParams: { model: req.model, systemInstruction: req.system, generationConfig },
  onDeviceParams: { createOptions: { expectedInputs, expectedOutputs }, promptOptions: { responseConstraint } },
});
// Records response.inferenceSource ("on_device" | "in_cloud") to Settings -> Usage
```

**Transparent routing, zero surprise charges:** Before every click, Motionpop shows a mint **`⚡ free · on-device`** chip (`0` credits) or a **`☁️ N`** cloud estimate. Mint actions run strictly in `ONLY_ON_DEVICE` mode and never silently bill credits. On Safari, Firefox, or while Nano downloads, `PREFER_ON_DEVICE` falls back to Cloud Gemini automatically.

![Motionpop Hybrid AI Sequence Diagram](https://raw.githubusercontent.com/AbhinavJawle/motionpop/main/docs/assets/diagrams/02-hybrid-ai-sequence.png)
*How on-device execution, explicit cloud escalation, and atomic credit transactions stay decoupled.*

| Tier | Engine (`firebase/ai`) | What It Handles |
| --- | --- | --- |
| **⚡ On-Device (`0` credits · offline)** | Chrome Gemini Nano (`ONLY_ON_DEVICE` / `PREFER_ON_DEVICE`) | **11 everyday tasks**, including Draw-a-Note edits (surgical remove, visual restyle, text/stat rewrites), Pip commands, 8-template offline drafts, recipe/look picking, slot JSON-patch & auto-fill, moment detection (`≤400` words), energy planning, and prompt prefill. |
| **☁️ Cloud Frontier (`ONLY_IN_CLOUD`)** | Gemini 4 Neon, 3.5 Flash-Lite, 3.8 Flash TTS, Nano Banana 2.1 + Vertex AI `lyria-002` | Brand-new custom animations, 21-template directing, multi-step Pip plans, retake review, B-roll indexing, Gemini TTS voices, 1K art/cutouts, and looping music. |

*(Firebase AI Logic is the zero-setup default. Power users can also plug in Ollama/LM Studio or a Gemini key in Settings while keeping Nano first via `firebaseProvider`.)*

---

### 2. Seven Firebase Products Working Together

| Firebase Product | How I Used It | Why It Mattered |
| --- | --- | --- |
| **Firebase AI Logic** | Default hybrid SDK (`AgentPlatformBackend('global')`, `InferenceMode`, `inferenceSource`) across 11 Nano tasks plus cloud text, vision, TTS, and images. | One client SDK gives Chrome free offline edits and non-Chrome browsers automatic cloud fallback with zero exposed keys. |
| **Firebase App Check** | `ReCaptchaEnterpriseProvider` with limited-use tokens across AI Logic, Firestore, Storage, and Next.js routes. | Protects AI endpoints, ledgers, and media proxies without browser secrets. |
| **Firebase Authentication** | Google Sign-In and Email/Password verified via `adminAuth().verifyIdToken()` on server routes. | Ties projects, synced `SKILL.md` packs, and starter credits to verified accounts. |
| **Cloud Firestore** | Projects, 200-step undo history, `SKILL.md` sync, AI telemetry, and a server-only atomic credit ledger (`allow write: if false`). | Enforces credit conservation via `db.runTransaction` with automatic failure refunds and abuse protection. |
| **Cloud Storage** | Raw video, cleaned 24 kHz audio, B-roll, Lyria WAVs, MP4/WebM exports, and public shares behind per-UID `storage.rules`. | Isolates large media per user while serving fast public links. |
| **Firebase Remote Config** | Live-tunes `routing_overrides`, Nano word caps, active models, credit costs, `exports_enabled`, and an instant `kill_switch`. | Rebalances local vs. cloud routing or halts spikes live with zero redeploy. |
| **Firebase App Hosting** | Serves Next.js 16 via `apps/web/apphosting.yaml` alongside the Cloud Run renderer and Secret Manager. | Auto-injects `FIREBASE_WEBAPP_CONFIG`, binds `JUDGE_EMAILS`, and scales SSR to zero. |

*Built with **Antigravity** and **8 official Firebase Agent Skills** (including AI Logic, App Hosting, Auth, Firestore, Remote Config, and Security Rules).*

---

### 3. Core Engine Stack & Judge Verification Map

- **Local Intake & Deterministic Engines:** WebGPU Whisper + local auto-cut run on drop; 21 reel templates, 9 explainer scenes, and 11 looks compile typed JSON into pure `seek(tMs)` HTML/SVG with no proprietary animation runtime (zero GSAP, pure Apache-2.0).
- **4-Stage Motion QA & Parity Export:** Static linter → `@hyperframes/lint` → opaque iframe DOM critic → Vision QA self-repair (max 2 rounds). Cloud Run exports 30 fps MP4/WebM at **`≤ 1.02%` pixel diff**. *(Extra diagrams: [Video Pipeline](https://raw.githubusercontent.com/AbhinavJawle/motionpop/main/docs/assets/diagrams/03-video-pipeline-sequence.png) · [Sandbox Parity & 4-Stage QA](https://raw.githubusercontent.com/AbhinavJawle/motionpop/main/docs/assets/diagrams/04-parity-and-verification.png).)*

| What to Verify | Exact File Path |
| --- | --- |
| Firebase AI Logic init + limited-use App Check | `apps/web/lib/firebase/client.ts` |
| Hybrid `InferenceMode`, `inferenceSource`, TTS & Image | `packages/ai/src/providers/firebase.ts`, `packages/ai/src/speech.ts`, `packages/ai/src/image.ts` |
| Client hybrid router + cold-offline Nano fallback | `apps/web/lib/ai/router-client.ts`, `packages/ai/src/router.ts` |
| Surgical frame notes + sandboxed iframe hit-test | `packages/ai/src/reel/note-local.ts`, `packages/motion/src/reel/custom-entry.ts`, `apps/web/lib/reel/note-look.ts` |
| Remote Config, server auth & atomic ledger | `packages/schemas/src/config.ts`, `apps/web/lib/firebase/verify.server.ts`, `services/render/src/store/ledger.ts` |
| Security rules + emulator tests | `firestore.rules`, `storage.rules`, `apps/web/rules/` |

**60-Second Hybrid Test (after the 5-second `/how-it-works` probe):**
1. **True Offline Editing:** Use Chrome **148+** (or Chrome 139–147 with `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`). Sign in with Google or the judge account, set **DevTools → Network → Offline**, then circle any headline/badge/symbol (`"make this text not bold"`, `"make it bigger"`, or `"remove this"`) or ask Pip (`"switch to cream look and hide captions"`). Both run at `0` credits and log `ranOn: "device"` in **Settings → Usage**.
2. **Cloud Escalation & Fallback:** Go back online and ask for a full custom redesign. Nano never silently bills and offers a 1-click **Try in the cloud** button. *(In Safari or Firefox, `PREFER_ON_DEVICE` falls back to Cloud Gemini automatically via `firebase/ai`.)*

---

## 🛠️ Challenges I Ran Into

### 1. My first two motion engines made slop and wouldn't "dance" with talking-head video
Getting AI motion graphics to look sharp and lock to a speaker's pacing was way harder than I expected. My first two engines spat out ugly, off-beat overlays over the speaker's face, and generating one giant whole-video JSON broke constantly.
- **How I fixed it:** Pivoted to **slot-based generation** where every graphic owns one word-anchored block on an integer-ms timeline. Strict templates, 11 studio looks, and the 4-stage QA gate catch broken layouts before they render.

### 2. Taming Chrome Gemini Nano from failing everything to surgical offline edits
Early on, Gemini Nano barely finished half the edits I sent it. It looped on broken JSON, overflowed its 9,216-token window, choked on `$schema` metadata, hallucinated optional enum fields (`template: "headline"`) during CSS edits, and hit ungestured download errors in `@firebase/ai@3.1.0` while `downloadable`. Worse, circling one element inside a custom scene failed because custom scenes live inside opaque sandboxed iframes where the parent page couldn't read circled DOM/SVG nodes.
- **Schemas & SDK guards:** I locked every Nano schema into CI (`schema-rules.test.ts`, `schema-caps.test.ts`: depth `≤ 3`, `≤ 6` optional fields, capped strings), added explicit `LanguageModel.availability` guards, and enforced post-condition invariants so CSS declarations can never leak into visible text or trigger unwanted template swaps. Running **3 `fast-check` fuzz suites (350 runs)** caught a real silent-drop bug in theme switching (`setReelTheme`).
- **Surgical iframe & built-in edits:** I added a read-only, token-verified `postMessage` geometric hit-test channel inside the custom iframe (`custom-entry.ts`), exact drawn-bounds `:nth-child` hit-testing for built-in scenes (`note-look.ts`), and scoped CSS patching (`note-local.ts`). Now Nano isolates the exact circled heading, counter, badge, or SVG symbol and edits **only that element** without breaking animations.

### 3. Whisper pause bleed, endless "whoosh" SFX, and flaky stock media
Whisper stretches the last word before a silence across the gap, so naive cuts clipped breath tails. Early sound effects were all repetitive whooshes, and stock lookups broke unpredictably.
- **How I fixed it:** Built a 10 ms speech-energy map in `OfflineAudioContext` to tighten word edges before duplicate-take (LCS) cutting. Wrote a **14-take procedural Web Audio SFX synth** across 5 families and wired multi-source fallbacks (Pixabay → Pexels → Wikimedia, Openverse CC attribution, SVG-sanitized logos, and offline `d3-geo` maps).

---

## 🏆 Accomplishments I'm Proud Of

- **Finally shipping the startup I kept putting off:** Going from one sheet of graph paper on Nov 11 to a live, Apache-2.0 hybrid video studio at [motionpop.app](https://motionpop.app) in my first hackathon.
- **11 genuine Chrome Gemini Nano tasks** wired through `firebase/ai` with live `inferenceSource` telemetry, surgical iframe & built-in element patching, and zero silent cloud spend.
- **Frame-accurate export parity (`≤ 1.02%` diff)** across 1080p MP4 and transparent WebM overlays with zero proprietary animation lock-in.
- **Built to production standards:** 7 Firebase products, client + server App Check, DNS-pinned SSRF protection for live web captures, opaque sandboxing, and **414 automated test files** (unit, `fast-check` fuzzing, emulator rules, and Cloud Run parity).

---

## 🧠 What I Learned

- **Small on-device models reward strict contracts, not longer prompts.** Tightening schemas, guarding constrained-decoder enum quirks, and fuzz-testing messy outputs turned Gemini Nano into a fast local editor for everyday tweaks.
- **Transparency beats invisible magic in hybrid AI.** Showing `⚡ free · on-device` vs. `☁️ N credits` upfront, and never silently billing when Nano says no, builds real creator trust.
- **Structured JSON beats melted pixels.** Creators don't want a slot machine that re-rolls a whole clip to fix one word. They want editable timeline blocks, 2-second retries, and transparent overlays for their NLE.
- **Scope harder upfront, contract the gnarly parts.** Specifying strict invariants for timelines and credit ledgers made them land on the first pass — and cutting nice-to-haves earlier would have saved days of rework.

---

## 🔮 What's Next for Motionpop

- **Cross-Platform Hybrid AI (Android & iOS):** Motionpop's shared **Firebase AI Logic** router makes bringing mobile review, instant caption fixes, and on-device Draw-a-Note edits to **Android (Gemini Nano)** and **iOS (Apple Foundation Models)** a direct next step.
- **Open `SKILL.md` Marketplace:** Let motion designers publish, share, and remix editing recipes and style packs inside Motionpop.
- **Team Review & Brand Kits:** Shared timelines with frame-accurate comments and locked typography/color kits for agencies.
- **Motionpop CLI & MCP Server:** Let developers and coding agents generate product launch and changelog videos straight from a Git repo.
