import {
  StartDraftSchema,
  type Format,
  type RecipeId,
  type ReelLook,
  type StartDraft,
} from '@motionpop/schemas';
import { handOffFile, type HandOffResult } from './hand-off';
import { readDraft } from './pending';

export interface SampleVideo {
  id: string;
  title: string;
  badge: string;
  duration: string;
  description: string;
  fileName: string;
  videoUrl: string;
  posterUrl: string;
  recommendedRecipeId: RecipeId;
}

export interface SampleGraphicPrompt {
  id: string;
  label: string;
  styleTag: string;
  skillId: string;
  styleId: string;
  recipeId: RecipeId;
  look: ReelLook;
  format: Format;
  accent: string;
  summary: string;
  prompt: string;
}

/**
 * Four real talking-head sample clips hosted in `public/samples/` so every user and evaluator
 * can preview, pick, and test auto-cut + word-synced reels with zero file-prep friction.
 */
export const SAMPLE_VIDEOS: readonly SampleVideo[] = [
  {
    id: 'creator-workflow',
    title: '3-Step Creator Workflow',
    badge: 'Creator Tips · 3 retakes',
    duration: '0:56',
    description:
      'Warm daylight desk take with 3 natural mid-sentence restarts, stats (4 hrs → 3 min, 32% → 84%), and a 3-step workflow.',
    fileName: 'creator-workflow-sample.mp4',
    videoUrl: '/samples/creator-workflow.mp4',
    posterUrl: '/samples/creator-workflow.jpg',
    recommendedRecipeId: 'tech-explainer',
  },
  {
    id: 'blockbuster-story',
    title: 'The $300B Blockbuster Mistake',
    badge: 'Business Story · 2 retakes',
    duration: '0:49',
    description:
      'Studio storytelling take on Netflix vs. Blockbuster ($50M offer → $300B giant) with live restarts and bold numbers.',
    fileName: 'blockbuster-story-sample.mp4',
    videoUrl: '/samples/blockbuster-story.mp4',
    posterUrl: '/samples/blockbuster-story.jpg',
    recommendedRecipeId: 'finance-business',
  },
  {
    id: 'airbnb-messy',
    title: 'How Cereal Boxes Saved Airbnb',
    badge: 'Founder Story · Messy raw take',
    duration: '0:40',
    description:
      'Raw founder story ($40K debt → $80B company) packed with pauses, filler words, and two mid-take resets for auto-cut.',
    fileName: 'airbnb-messy-sample.mp4',
    videoUrl: '/samples/airbnb-messy.mp4',
    posterUrl: '/samples/airbnb-messy.jpg',
    recommendedRecipeId: 'podcast-story',
  },
  {
    id: 'editing-tips',
    title: 'Cut Editing Time by 80%',
    badge: 'Productivity · 3-part list',
    duration: '0:49',
    description:
      'Crisp 3-part creator checklist (80% faster, +40% retention, 5s vs 50s restyling) with natural pauses and restarts.',
    fileName: 'editing-tips-sample.mp4',
    videoUrl: '/samples/editing-tips.mp4',
    posterUrl: '/samples/editing-tips.jpg',
    recommendedRecipeId: 'tech-explainer',
  },
] as const;

/**
 * Four concise, engine-tuned standalone motion graphic prompts across distinct visual grammars.
 * Selecting one auto-fills the prompt input and carries its matching community director skill.
 */
export const SAMPLE_GRAPHIC_PROMPTS: readonly SampleGraphicPrompt[] = [
  {
    id: 'vox-editorial',
    label: 'Editorial Paper Collage',
    styleTag: 'Vox-style',
    skillId: 'vox-paper-collage',
    styleId: 'paper-collage',
    recipeId: 'documentary-explainer',
    look: 'cream',
    format: '16:9',
    accent: '#D96648',
    summary: 'Torn paper cards, archival stamps & leader arrows',
    prompt:
      'Explain why the Suez Canal carries 12% of global trade. Show a torn-paper map card of Egypt, a bold 12% stat callout, highlighter sweep, and a curved leader arrow to a container ship cutout.',
  },
  {
    id: 'cosmos-flat',
    label: 'Cosmos Flat Vector',
    styleTag: 'Kurzgesagt-style',
    skillId: 'kurzgesagt-flat-world',
    styleId: 'creator-dark',
    recipeId: 'documentary-explainer',
    look: 'mono',
    format: '16:9',
    accent: '#38BDF8',
    summary: 'Bold flat-vector space art & glowing orbital geometry',
    prompt:
      'Visualize how light travels from the Sun to Earth in 8 minutes 20 seconds. Glowing flat-vector sun, deep-space orbital rings, a 150M km distance beam, and a crisp animated timer.',
  },
  {
    id: 'visual-math',
    label: 'Visual Math Proof',
    styleTag: '3Blue1Brown-style',
    skillId: '3b1b-visual-math',
    styleId: 'blueprint-schematic',
    recipeId: 'tech-explainer',
    look: 'mono',
    format: '16:9',
    accent: '#60A5FA',
    summary: 'Dark mathematical diagrams, glowing vectors & curves',
    prompt:
      'Show how a neural network turns a 10x10 pixel grid into a prediction. Light up input nodes, pulse weighted edges in cyan and coral, and animate the output bar climbing to 0.94 confidence.',
  },
  {
    id: 'keynote-launch',
    label: 'Keynote Glass Launch',
    styleTag: 'Product Launch',
    skillId: 'apple-launch-film',
    styleId: 'apple-keynote',
    recipeId: 'product-launch',
    look: 'mono',
    format: '16:9',
    accent: '#A78BFA',
    summary: 'Frosted glass spec cards & spring hardware reveal',
    prompt:
      'Product launch reveal for a pocket-sized on-device AI chip. Frosted glass spec cards springing open over a deep gradient — 320 ms latency, 0 cloud calls, and 100% offline privacy.',
  },
] as const;

/** Fetch a bundled sample video and hand it into the normal upload -> configure pipeline. */
export async function handOffSampleVideo(
  sample: SampleVideo,
  draft: StartDraft = readDraft(),
): Promise<HandOffResult> {
  try {
    const res = await fetch(sample.videoUrl);
    if (!res.ok) {
      return { ok: false, message: `Couldn’t load “${sample.title}” (${res.status}). Try again.` };
    }
    const blob = await res.blob();
    const file = new File([blob], sample.fileName, { type: 'video/mp4' });
    const nextDraft = StartDraftSchema.parse({
      ...draft,
      format: '9:16',
      formatChosen: true,
      recipeId: sample.recommendedRecipeId,
      title: sample.title,
    });
    return handOffFile(file, nextDraft);
  } catch {
    return { ok: false, message: `Couldn’t load “${sample.title}” in this browser. Try again.` };
  }
}
