// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_GRAPHIC_PROMPTS, SAMPLE_VIDEOS } from '@/lib/intake/samples';
import { SamplePromptPicker } from './sample-prompt-picker';
import { SampleVideoModal } from './sample-video-modal';

const push = vi.hoisted(() => vi.fn());
const handOffSampleVideo = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/ui/toast', () => ({ toast: { error: toastError } }));
vi.mock('@/lib/intake/samples', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/intake/samples')>();
  return { ...actual, handOffSampleVideo };
});

beforeEach(() => {
  push.mockReset();
  handOffSampleVideo.mockReset();
  toastError.mockReset();
});
afterEach(cleanup);

describe('SampleVideoModal', () => {
  it('lists all 4 sample videos with descriptions and hands off the selected clip to configure', async () => {
    handOffSampleVideo.mockResolvedValue({ ok: true });
    const onClose = vi.fn();
    render(<SampleVideoModal open onClose={onClose} />);

    for (const v of SAMPLE_VIDEOS) {
      expect(screen.getByText(v.title)).toBeTruthy();
      expect(screen.getByText(v.description)).toBeTruthy();
    }

    const useButtons = screen.getAllByRole('button', { name: /Use this video/i });
    expect(useButtons).toHaveLength(4);
    fireEvent.click(useButtons[1]!);

    await waitFor(() => expect(push).toHaveBeenCalledWith('/start/configure'));
    expect(handOffSampleVideo).toHaveBeenCalledWith(SAMPLE_VIDEOS[1], undefined);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens an inline video preview when Preview is clicked', () => {
    render(<SampleVideoModal open onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${SAMPLE_VIDEOS[0]!.title}` }));
    const video = document.querySelector('video');
    expect(video).not.toBeNull();
    expect(video?.getAttribute('src')).toBe(SAMPLE_VIDEOS[0]!.videoUrl);
  });
});

describe('SamplePromptPicker', () => {
  it('renders all 4 motion graphic prompt cards and emits the selected prompt on click', () => {
    const onSelect = vi.fn();
    render(<SamplePromptPicker selectedId={null} onSelect={onSelect} />);

    for (const p of SAMPLE_GRAPHIC_PROMPTS) {
      expect(screen.getByText(p.label)).toBeTruthy();
    }

    fireEvent.click(screen.getByTestId(`sample-prompt-${SAMPLE_GRAPHIC_PROMPTS[2]!.id}`));
    expect(onSelect).toHaveBeenCalledWith(SAMPLE_GRAPHIC_PROMPTS[2]);
  });
});
