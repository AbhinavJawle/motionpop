'use client';

import type { StartDraft } from '@motionpop/schemas';
import { ArrowRight, AudioLines, Loader2, Pause, Play, Volume2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { btn, paper, poster } from '@/components/paper/kit';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { CONFIGURE } from '@/lib/intake/hand-off';
import {
  handOffSampleVoiceover,
  SAMPLE_VOICEOVERS,
  type SampleVoiceover,
} from '@/lib/intake/samples';

function waveBars(seed: string, count = 34): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Array.from({ length: count }, (_, i) => {
    const v = Math.abs(Math.sin((h % 89) * 0.17 + i * 0.61) * 0.65 + Math.cos(i * 1.29) * 0.35);
    return Math.round(22 + v * 78);
  });
}

export function SampleVoiceoverModal({
  open,
  onClose,
  draft,
}: {
  open: boolean;
  onClose: () => void;
  draft?: StartDraft;
}) {
  if (!open) return null;
  return <SampleVoiceoverDialog onClose={onClose} draft={draft} />;
}

function SampleVoiceoverDialog({ onClose, draft }: { onClose: () => void; draft?: StartDraft }) {
  const router = useRouter();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const stopAudio = () => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    const audioEl = audioRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loadingId) onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      if (audioEl) {
        audioEl.pause();
        audioEl.removeAttribute('src');
        audioEl.load();
      }
    };
  }, [loadingId, onClose]);

  const togglePlay = (sample: SampleVoiceover) => {
    const el = audioRef.current;
    if (!el) return;
    if (playingId === sample.id) {
      el.pause();
      setPlayingId(null);
      return;
    }
    el.pause();
    el.src = sample.audioUrl;
    el.currentTime = 0;
    setProgress((p) => ({ ...p, [sample.id]: 0 }));
    setPlayingId(sample.id);
    void el.play().catch(() => {
      setPlayingId(null);
    });
  };

  const pick = async (sample: SampleVoiceover) => {
    if (loadingId) return;
    stopAudio();
    setLoadingId(sample.id);
    const res = await handOffSampleVoiceover(sample, draft);
    if (!res.ok) {
      toast.error(res.message);
      setLoadingId(null);
      return;
    }
    onClose();
    router.push(CONFIGURE);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sample-voiceovers-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-[2px] sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loadingId) onClose();
      }}
    >
      <audio
        ref={audioRef}
        preload="none"
        onTimeUpdate={(e) => {
          if (!playingId) return;
          const a = e.currentTarget;
          if (Number.isFinite(a.duration) && a.duration > 0) {
            setProgress((p) => ({ ...p, [playingId]: Math.min(1, a.currentTime / a.duration) }));
          }
        }}
        onEnded={() => {
          if (playingId) setProgress((p) => ({ ...p, [playingId]: 0 }));
          setPlayingId(null);
        }}
        className="hidden"
      />
      <div
        className={cn(
          paper.frame,
          'flex max-h-[90dvh] w-full max-w-[1020px] flex-col overflow-hidden bg-paper shadow-[8px_8px_0_#000]',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b-2 border-ink bg-paper px-6 py-5">
          <div>
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-[#ddd6fe] px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.06em] text-ink uppercase">
              <AudioLines className="size-3" strokeWidth={2.2} aria-hidden />3 studio voiceovers ·
              Audio-only motion graphics
            </div>
            <h2
              id="sample-voiceovers-title"
              className={cn(poster, 'text-[clamp(28px,3.6vw,40px)] leading-none')}
            >
              Try a sample voiceover
            </h2>
            <p className="mt-1.5 max-w-[680px] text-[13px] leading-relaxed text-black/65">
              Listen to any Gemini 3.8 Flash TTS narration—no camera footage needed—then open it in
              Motionpop to auto-transcribe and direct word-synced AI motion graphics.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingId !== null}
            onClick={onClose}
            aria-label="Close sample voiceovers"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-paper text-ink transition-colors hover:bg-mist disabled:opacity-40"
          >
            <X className="size-4" strokeWidth={2.2} aria-hidden />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {SAMPLE_VOICEOVERS.map((sample) => {
              const isPlaying = playingId === sample.id;
              const isLoading = loadingId === sample.id;
              const anyLoading = loadingId !== null;
              const bars = waveBars(sample.id);
              const pct = progress[sample.id] ?? 0;

              return (
                <article
                  key={sample.id}
                  data-testid={`sample-voiceover-${sample.id}`}
                  className="flex flex-col overflow-hidden rounded-[12px] border-2 border-ink bg-paper shadow-[4px_4px_0_#000]"
                >
                  <div className="relative flex flex-col justify-between gap-4 border-b-2 border-ink bg-ink p-4 text-paper">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-paper/30 bg-paper/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-paper">
                        <Volume2 className="size-3" strokeWidth={2.2} aria-hidden />
                        {sample.voiceLabel}
                      </span>
                      <span className="rounded-md border border-paper/30 bg-paper/10 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-paper">
                        {sample.duration}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => togglePlay(sample)}
                        aria-label={
                          isPlaying ? `Pause ${sample.title}` : `Preview ${sample.title}`
                        }
                        className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-paper bg-paper text-ink shadow-[2px_2px_0_rgba(255,255,255,0.28)] transition-transform hover:scale-105"
                      >
                        {isPlaying ? (
                          <Pause className="size-4 fill-ink" strokeWidth={2.2} aria-hidden />
                        ) : (
                          <Play className="ml-0.5 size-4 fill-ink" strokeWidth={2.2} aria-hidden />
                        )}
                      </button>

                      <div
                        aria-hidden
                        className="flex h-11 flex-1 items-center gap-[2.5px] overflow-hidden"
                      >
                        {bars.map((h, idx) => {
                          const played = isPlaying && idx / bars.length <= pct;
                          return (
                            <span
                              key={idx}
                              className="flex-1 rounded-full transition-colors duration-150"
                              style={{
                                height: `${h}%`,
                                backgroundColor: played ? sample.accent : 'rgba(255,255,255,0.34)',
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-ink/25 bg-mist px-2.5 py-0.5 font-mono text-[10px] font-medium text-black/80">
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: sample.accent }}
                        aria-hidden
                      />
                      {sample.badge}
                    </span>
                    <h3 className="mt-2.5 text-[16px] leading-snug font-bold text-ink">
                      {sample.title}
                    </h3>
                    <p className="mt-1.5 text-[12px] leading-[1.5] text-black/65">
                      {sample.description}
                    </p>
                    <blockquote className="mt-3 flex-1 rounded-lg border border-ink/15 bg-mist/70 p-2.5 text-[11px] leading-[1.5] text-black/70">
                      “{sample.script}”
                    </blockquote>
                    <button
                      type="button"
                      disabled={anyLoading}
                      onClick={() => void pick(sample)}
                      className={btn('flame', 'sm', false, 'mt-4 w-full justify-center')}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" aria-hidden />
                          Loading voiceover…
                        </>
                      ) : (
                        <>
                          Use this voiceover
                          <ArrowRight className="size-3.5" strokeWidth={2.2} aria-hidden />
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
