'use client';

import { Check, Sparkles } from 'lucide-react';
import { cn } from '@/lib/cn';
import { SAMPLE_GRAPHIC_PROMPTS, type SampleGraphicPrompt } from '@/lib/intake/samples';

export function SamplePromptPicker({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (sample: SampleGraphicPrompt) => void;
}) {
  return (
    <div className="w-full" data-testid="sample-graphic-prompts">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.04em] text-ink uppercase">
          <Sparkles className="size-3.5 text-flame" strokeWidth={2.2} aria-hidden />
          Sample motion graphic prompts
        </span>
        <span className="text-[11px] text-black/55">
          Click any style to auto-fill the prompt &amp; match its visual look
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {SAMPLE_GRAPHIC_PROMPTS.map((sample) => {
          const active = selectedId === sample.id;
          return (
            <button
              key={sample.id}
              type="button"
              data-testid={`sample-prompt-${sample.id}`}
              aria-pressed={active}
              onClick={() => onSelect(sample)}
              className={cn(
                'group flex flex-col items-start rounded-[11px] border-2 p-3 text-left transition-all',
                active
                  ? 'border-ink bg-ink text-paper shadow-[3px_3px_0_#ff6a3d]'
                  : 'border-ink bg-paper text-ink shadow-[3px_3px_0_#000] hover:-translate-y-0.5 hover:bg-mist',
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-full border border-ink"
                    style={{ background: sample.accent }}
                  />
                  <span
                    className={cn(
                      'font-mono text-[10px] font-semibold uppercase tracking-[0.04em]',
                      active ? 'text-paper/80' : 'text-black/60',
                    )}
                  >
                    {sample.styleTag}
                  </span>
                </span>
                {active && <Check className="size-3.5 shrink-0 text-flame" strokeWidth={2.6} />}
              </div>
              <span className="mt-1.5 text-[13px] leading-snug font-bold">{sample.label}</span>
              <span
                className={cn(
                  'mt-1 line-clamp-2 text-[11.5px] leading-[1.45]',
                  active ? 'text-paper/75' : 'text-black/60',
                )}
              >
                {sample.prompt}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
