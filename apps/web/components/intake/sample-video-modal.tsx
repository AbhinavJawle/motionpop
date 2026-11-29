'use client';

import type { StartDraft } from '@motionpop/schemas';
import { ArrowRight, Film, Loader2, Pause, Play, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { btn, paper, poster } from '@/components/paper/kit';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/cn';
import { CONFIGURE } from '@/lib/intake/hand-off';
import { handOffSampleVideo, SAMPLE_VIDEOS, type SampleVideo } from '@/lib/intake/samples';

export function SampleVideoModal({
  open,
  onClose,
  draft,
}: {
  open: boolean;
  onClose: () => void;
  draft?: StartDraft;
}) {
  if (!open) return null;
  return <SampleVideoDialog onClose={onClose} draft={draft} />;
}

function SampleVideoDialog({ onClose, draft }: { onClose: () => void; draft?: StartDraft }) {
  const router = useRouter();
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loadingId) onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [loadingId, onClose]);

  const pick = async (sample: SampleVideo) => {
    if (loadingId) return;
    setPlayingId(null);
    setLoadingId(sample.id);
    const res = await handOffSampleVideo(sample, draft);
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
      aria-labelledby="sample-videos-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-[2px] sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loadingId) onClose();
      }}
    >
      <div
        className={cn(
          paper.frame,
          'flex max-h-[90dvh] w-full max-w-[1060px] flex-col overflow-hidden bg-paper shadow-[8px_8px_0_#000]',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b-2 border-ink bg-paper px-6 py-5">
          <div>
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-[#fde68a] px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-[0.06em] text-ink uppercase">
              <Film className="size-3" strokeWidth={2.2} aria-hidden />4 ready-to-edit talking-head
              takes
            </div>
            <h2
              id="sample-videos-title"
              className={cn(poster, 'text-[clamp(28px,3.6vw,40px)] leading-none')}
            >
              Use a sample video
            </h2>
            <p className="mt-1.5 max-w-[680px] text-[13px] leading-relaxed text-black/65">
              Preview any raw talking-head clip—dead air, retakes and all—then open it straight in
              Motionpop to test local Whisper transcription, auto-cut, and word-synced motion
              graphics.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingId !== null}
            onClick={onClose}
            aria-label="Close sample videos"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-paper text-ink transition-colors hover:bg-mist disabled:opacity-40"
          >
            <X className="size-4" strokeWidth={2.2} aria-hidden />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {SAMPLE_VIDEOS.map((sample) => {
              const isPlaying = playingId === sample.id;
              const isLoading = loadingId === sample.id;
              const anyLoading = loadingId !== null;
              return (
                <article
                  key={sample.id}
                  data-testid={`sample-video-${sample.id}`}
                  className="flex flex-col overflow-hidden rounded-[12px] border-2 border-ink bg-paper shadow-[4px_4px_0_#000]"
                >
                  <div className="relative aspect-[9/12] w-full overflow-hidden border-b-2 border-ink bg-ink">
                    {isPlaying ? (
                      <video
                        key={sample.id}
                        src={sample.videoUrl}
                        poster={sample.posterUrl}
                        controls
                        autoPlay
                        playsInline
                        onEnded={() => setPlayingId(null)}
                        className="size-full object-cover"
                      />
                    ) : (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={sample.posterUrl}
                          alt={sample.title}
                          className="size-full object-cover object-top"
                        />
                        <button
                          type="button"
                          onClick={() => setPlayingId(sample.id)}
                          aria-label={`Preview ${sample.title}`}
                          className="group absolute inset-0 flex items-center justify-center bg-black/20 transition-colors hover:bg-black/35"
                        >
                          <span className="flex size-12 items-center justify-center rounded-full border-2 border-ink bg-paper text-ink shadow-[3px_3px_0_#000] transition-transform group-hover:scale-105">
                            <Play className="ml-0.5 size-5 fill-ink" strokeWidth={2} aria-hidden />
                          </span>
                        </button>
                      </>
                    )}

                    <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-md border-[1.5px] border-ink bg-paper/95 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink">
                      {sample.duration}
                    </span>

                    {isPlaying && (
                      <button
                        type="button"
                        onClick={() => setPlayingId(null)}
                        aria-label={`Stop previewing ${sample.title}`}
                        className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-md border-[1.5px] border-ink bg-paper/95 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink hover:bg-mist"
                      >
                        <Pause className="size-2.5" strokeWidth={2.4} aria-hidden />
                        Stop
                      </button>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-3.5">
                    <span className="w-fit rounded-full border border-ink/25 bg-mist px-2 py-0.5 font-mono text-[10px] font-medium text-black/75">
                      {sample.badge}
                    </span>
                    <h3 className="mt-2 text-[15px] leading-snug font-bold text-ink">
                      {sample.title}
                    </h3>
                    <p className="mt-1.5 flex-1 text-[12px] leading-[1.5] text-black/65">
                      {sample.description}
                    </p>
                    <button
                      type="button"
                      disabled={anyLoading}
                      onClick={() => void pick(sample)}
                      className={btn('flame', 'sm', false, 'mt-3.5 w-full justify-center')}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin" aria-hidden />
                          Loading video…
                        </>
                      ) : (
                        <>
                          Use this video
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
