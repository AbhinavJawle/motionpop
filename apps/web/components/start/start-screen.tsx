'use client';

import { RecipeIdSchema, type Format } from '@motionpop/schemas';
import { AudioLines, Film, Mic, Sparkles, Upload } from 'lucide-react';
import { SamplePromptPicker } from '@/components/intake/sample-prompt-picker';
import { SampleVideoModal } from '@/components/intake/sample-video-modal';
import { SampleVoiceoverModal } from '@/components/intake/sample-voiceover-modal';
import { btn, paper, PaperPage, poster } from '@/components/paper/kit';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { START_COPY as C } from '@/lib/dashboard/copy';
import { CONFIGURE, handOffFile, handOffFiles } from '@/lib/intake/hand-off';
import type { SampleGraphicPrompt } from '@/lib/intake/samples';
import { handOffSingle, SINGLE_MAX_CHARS } from '@/lib/intake/single';
import { useStartDraft } from '@/lib/intake/use-start-draft';
import { ProjectTopBar } from './project-top-bar';
import { putScriptDraft, readScriptDraft } from '@/lib/script/hand-off';
import { StartHero } from './start-hero';

const ACCEPT =
  'audio/*,video/mp4,video/quicktime,video/webm,image/png,image/jpeg,image/webp,.mp3,.wav,.m4a,.aac,.webm,.ogg,.opus,.mp4,.mov,.png,.jpg,.jpeg,.webp';

/** Static waveform of the Record panel. Deterministic heights. */
const WAVE = Array.from({ length: 60 }, (_, i) => {
  const v = Math.abs(Math.sin(i * 1.7) * 0.6 + Math.sin(i * 0.43) * 0.4);
  return Math.max(0.12, Math.min(1, v));
});

/**
 * `/start` (spec 11 R7, redrawn in spec 35): the project bar, a poster headline with Pip, and
 * three ways in as storyboard panels. Every path stores the audio and hands it to `/processing/new` (design §2.5).
 */
export function StartScreen() {
  const router = useRouter();
  const search = useSearchParams();
  const [draft, update] = useStartDraft();
  const [busy, setBusy] = useState(false);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [voiceoversOpen, setVoiceoversOpen] = useState(false);
  const focusGraphic = search.get('mode') === 'graphic';

  // `?style=`, `?recipe=`, and `?skill=` from `/styles`, `/recipes`, or `/skills` preselect the draft (spec 11, 40, 43).
  const style = search.get('style');
  const recipeParam = search.get('recipe');
  const skillParam = search.get('skill');
  useEffect(() => {
    const parsedRecipe = recipeParam ? RecipeIdSchema.safeParse(recipeParam) : null;
    const recipe = parsedRecipe?.success ? parsedRecipe.data : undefined;
    const patch: Partial<typeof draft> = {};
    if (style && style !== draft.styleId) patch.styleId = style;
    if (recipe && recipe !== draft.recipeId) {
      patch.recipeId = recipe;
      if (draft.userSkillId) patch.userSkillId = undefined;
    }
    if (skillParam && skillParam !== draft.userSkillId) {
      patch.userSkillId = skillParam;
    }
    if (Object.keys(patch).length > 0) update(patch);
  }, [style, recipeParam, skillParam, draft.styleId, draft.recipeId, draft.userSkillId, update]);

  const go = async (
    work: () => Promise<{ ok: true } | { ok: false; message: string }>,
    to: string = CONFIGURE,
  ) => {
    if (busy) return;
    setBusy(true);
    const r = await work();
    if (r.ok) router.push(to);
    else {
      toast.error(r.message);
      setBusy(false);
    }
  };

  return (
    <PaperPage>
      <ProjectTopBar />
      <main className="mx-auto w-full max-w-[1240px] px-6 pb-20 lg:px-10">
        <StartHero bubble={C.eyebrow} headline={C.headline} subline={C.subline} />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-3 md:gap-0">
          <RecordCard onStart={() => router.push('/start/record')} />
          <UploadCard
            busy={busy}
            onFiles={(files) =>
              void go(() =>
                files.length === 1 ? handOffFile(files[0]!, draft) : handOffFiles(files, draft),
              )
            }
            onOpenSamples={() => setSamplesOpen(true)}
            onOpenVoiceovers={() => setVoiceoversOpen(true)}
          />
          <ScriptCard initial={search.get('text') ?? readScriptDraft()} />
        </div>
        <div className="mt-12 border-t-2 border-ink pt-8">
          <SingleGraphic
            busy={busy}
            autoFocus={focusGraphic}
            initialFormat={draft.format}
            onMake={(prompt, format, sample) =>
              void go(
                () =>
                  handOffSingle(
                    prompt,
                    {
                      ...draft,
                      format,
                      formatChosen: true,
                      ...(sample
                        ? {
                            userSkillId: sample.skillId,
                            styleId: sample.styleId,
                            recipeId: sample.recipeId,
                          }
                        : {}),
                    },
                    sample?.look ?? 'mono',
                  ),
                CONFIGURE,
              )
            }
          />
        </div>
      </main>
      <SampleVideoModal open={samplesOpen} onClose={() => setSamplesOpen(false)} draft={draft} />
      <SampleVoiceoverModal
        open={voiceoversOpen}
        onClose={() => setVoiceoversOpen(false)}
        draft={draft}
      />
    </PaperPage>
  );
}

const SLANT = { first: paper.slantFirst, mid: paper.slantMid, last: paper.slantLast } as const;

/** One way in, as a storyboard panel leaning into its neighbours (md and up). */
function Card({
  slant,
  className,
  title,
  body,
  children,
  testId,
}: {
  slant: keyof typeof SLANT;
  className: string;
  title: string;
  body: string;
  children: ReactNode;
  testId: string;
}) {
  return (
    <div className={cn(paper.outline, 'md:-mx-[2px]')}>
      <section
        data-testid={testId}
        className={cn(
          SLANT[slant],
          'flex h-full min-h-[380px] flex-col rounded-xl px-8 pt-8 pb-8 md:rounded-none',
          slant !== 'first' && 'md:pl-12',
          slant !== 'last' && 'md:pr-12',
          className,
        )}
      >
        <h2 className={cn(poster, 'text-[56px]')}>{title}</h2>
        <p className="mt-2 text-[14px]">{body}</p>
        <div className="mt-auto pt-8">{children}</div>
      </section>
    </div>
  );
}

function RecordCard({ onStart }: { onStart: () => void }) {
  return (
    <Card
      testId="start-record"
      slant="first"
      className="bg-flame"
      title={C.record.title}
      body={C.record.body}
    >
      <div aria-hidden className="mb-7 flex h-12 items-center gap-[3px] overflow-hidden">
        {WAVE.map((v, i) => (
          <span
            key={i}
            className="w-[3px] rounded-full bg-ink"
            style={{ height: `${Math.round(v * 46)}px`, opacity: i > 44 ? 0.3 : 1 }}
          />
        ))}
      </div>
      <button type="button" onClick={onStart} className={btn('ink', 'lg')}>
        <Mic className="size-4" strokeWidth={2} aria-hidden />
        {C.record.cta}
      </button>
    </Card>
  );
}

function UploadCard({
  busy,
  onFiles,
  onOpenSamples,
  onOpenVoiceovers,
}: {
  busy: boolean;
  onFiles: (files: File[]) => void;
  onOpenSamples: () => void;
  onOpenVoiceovers: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const list = Array.from(e.dataTransfer.files);
    if (list.length > 0) onFiles(list);
  };
  return (
    <Card
      testId="start-upload"
      slant="mid"
      className="bg-paper"
      title={C.upload.title}
      body={C.upload.body}
    >
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          'flex min-h-[144px] flex-col items-center justify-center gap-2.5 rounded-[10px] border-2 border-dashed border-ink px-4 py-3.5 transition-colors',
          over ? 'bg-[#eef5fc]' : 'bg-mist',
        )}
      >
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <span className="rounded-full border border-ink bg-ink px-2 py-0.5 font-mono text-[9.5px] font-semibold tracking-[0.06em] text-paper uppercase">
            Multi-file
          </span>
          {(['Video', 'Audio', 'B-roll', 'Images'] as const).map((kind) => (
            <span
              key={kind}
              className="rounded-full border border-ink/25 bg-paper px-2 py-0.5 font-mono text-[9.5px] text-black/70"
            >
              +{kind}
            </span>
          ))}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className={btn('paper', 'md')}
        >
          <Upload className="size-4 shrink-0" strokeWidth={2} aria-hidden />
          {over ? 'Drop files here' : C.upload.drop}
        </button>
        <p className="text-center text-[10.5px] leading-snug text-black/60">{C.upload.formats}</p>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            if (list.length > 0) onFiles(list);
          }}
        />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="start-sample-videos"
          disabled={busy}
          onClick={onOpenSamples}
          className={btn('flame', 'sm', false, 'disabled:opacity-50')}
        >
          <Film className="size-3.5" strokeWidth={2.2} aria-hidden />
          Use sample videos (4)
        </button>
        <button
          type="button"
          data-testid="start-sample-voiceovers"
          disabled={busy}
          onClick={onOpenVoiceovers}
          className={btn('paper', 'sm', false, 'disabled:opacity-50')}
        >
          <AudioLines className="size-3.5" strokeWidth={2.2} aria-hidden />
          Try voiceovers (3)
        </button>
      </div>
    </Card>
  );
}

/** Paste script: the typed text goes to `/start/script` (task 18), where the voice is made. */
function ScriptCard({ initial }: { initial: string }) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const open = () => {
    putScriptDraft(text);
    router.push('/start/script');
  };
  return (
    <Card
      testId="start-script"
      slant="last"
      className="bg-ink text-paper"
      title={C.script.title}
      body={C.script.body}
    >
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            open();
          }
        }}
        rows={3}
        aria-label="Script"
        placeholder={C.script.placeholder}
        className="mb-5 h-[92px] w-full resize-none rounded-[10px] border-2 border-paper/40 bg-transparent px-3.5 py-3 text-[14px] text-paper outline-none placeholder:text-paper/50 focus:border-paper"
      />
      <button type="button" onClick={open} className={btn('paper', 'lg', true)}>
        {C.script.cta}
      </button>
    </Card>
  );
}

const GRAPHIC_FORMATS: readonly Format[] = ['16:9', '9:16', '1:1'];

/**
 * "Or just make a single graphic": the user describes the motion graphic they want in a prompt,
 * then configures Recipe, Visual Style (Paper Collage / Vox, Dark Tech, Newsprint, etc.), custom
 * SKILL.md, and AI cutout visuals on `/start/configure`.
 */
function SingleGraphic({
  busy,
  autoFocus,
  initialFormat,
  onMake,
}: {
  busy: boolean;
  autoFocus: boolean;
  initialFormat: Format;
  onMake: (prompt: string, format: Format, sample: SampleGraphicPrompt | null) => void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const [prompt, setPrompt] = useState('');
  const [format, setFormat] = useState<Format>(initialFormat);
  const [selectedSample, setSelectedSample] = useState<SampleGraphicPrompt | null>(null);
  const trimmed = prompt.trim();
  const tooLong = trimmed.length > SINGLE_MAX_CHARS;

  useEffect(() => {
    if (!autoFocus) return;
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    promptRef.current?.focus();
  }, [autoFocus]);

  const submit = () => {
    if (busy || trimmed.length === 0 || tooLong) return;
    onMake(trimmed, format, selectedSample);
  };

  const handleSelectSample = (sample: SampleGraphicPrompt) => {
    setSelectedSample(sample);
    setPrompt(sample.prompt);
    setFormat(sample.format);
    promptRef.current?.focus();
  };

  return (
    <section
      ref={sectionRef}
      id="motion-graphics"
      data-testid="start-motion-graphics"
      className="rounded-[16px] border-2 border-ink bg-paper p-6 shadow-[6px_6px_0_#000] sm:p-7"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-[#fde68a] px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.06em] text-ink uppercase">
            <Sparkles className="size-3" strokeWidth={2.2} aria-hidden />
            Standalone Motion Graphics · MP4 &amp; Alpha WebM
          </span>
          <h2 className={cn(poster, 'mt-2 text-[clamp(32px,4vw,44px)] leading-none')}>
            {C.single}
          </h2>
          <p className="mt-1.5 text-[13px] text-black/65">
            Describe any animated explainer, chart, math visual, or product reveal—or pick a sample
            prompt below to copy it straight in.
          </p>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Graphic aspect ratio">
          <span className="mr-1 font-mono text-[11px] uppercase text-black/50">Format</span>
          {GRAPHIC_FORMATS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={format === f}
              onClick={() => setFormat(f)}
              className={cn(
                'rounded-md border-[1.5px] px-2.5 py-1 font-mono text-[11px] font-medium transition-colors',
                format === f
                  ? 'border-ink bg-ink text-paper'
                  : 'border-ink/35 bg-paper text-ink hover:border-ink',
              )}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="mt-5 flex flex-col gap-4"
      >
        <div className={cn(paper.field, 'flex flex-col gap-2 p-3 sm:flex-row sm:items-end')}>
          <textarea
            ref={promptRef}
            rows={2}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              if (selectedSample && e.target.value.trim() === '') setSelectedSample(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            aria-label="Describe the motion graphic"
            placeholder="Editorial paper-collage explainer on how global shipping lanes work…"
            maxLength={SINGLE_MAX_CHARS}
            className="min-h-[54px] w-full flex-1 resize-none bg-transparent px-1.5 py-1 text-[14px] leading-relaxed outline-none placeholder:text-black/45"
          />
          <button
            type="submit"
            disabled={busy || trimmed.length === 0 || tooLong}
            className={btn('flame', 'md', false, 'shrink-0')}
          >
            <Sparkles className="size-4" strokeWidth={2.2} aria-hidden />
            Make it
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
          <p className={cn(tooLong ? 'text-error' : 'text-black/60')}>
            {tooLong
              ? `Keep the prompt under ${SINGLE_MAX_CHARS} characters.`
              : selectedSample
                ? `Matched style: ${selectedSample.label} (${selectedSample.styleTag}) — edit the prompt if you like, then click Make it.`
                : 'Next: fine-tune your visual style (Paper Collage, Cosmos Flat Vector, Visual Math, Keynote Launch, or custom SKILL.md) and export MP4 or transparent WebM.'}
          </p>
          {selectedSample && (
            <button
              type="button"
              onClick={() => {
                setSelectedSample(null);
                setPrompt('');
              }}
              className="font-mono text-[11px] underline underline-offset-4 hover:text-flame"
            >
              Clear selection
            </button>
          )}
        </div>

        <SamplePromptPicker selectedId={selectedSample?.id ?? null} onSelect={handleSelectSample} />
      </form>
    </section>
  );
}
