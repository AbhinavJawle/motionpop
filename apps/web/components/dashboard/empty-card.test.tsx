// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmptyCard } from './empty-card';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock('@/components/landing/pip-loop', () => ({ PipLoop: () => null }));

beforeEach(() => {
  push.mockReset();
});
afterEach(cleanup);

describe('EmptyCard sample launchers', () => {
  it('opens the sample video modal when Use sample videos is clicked', () => {
    render(<EmptyCard drag="idle" onWake={() => {}} />);
    expect(screen.queryByRole('button', { name: /Try a sample/i })).toBeNull();
    fireEvent.click(screen.getByTestId('empty-sample-videos'));
    expect(screen.getByRole('dialog', { name: /Use a sample video/i })).toBeTruthy();
  });

  it('opens the sample voiceover modal when Try voiceovers is clicked', () => {
    render(<EmptyCard drag="idle" onWake={() => {}} />);
    fireEvent.click(screen.getByTestId('empty-sample-voiceovers'));
    expect(screen.getByRole('dialog', { name: /Try a sample voiceover/i })).toBeTruthy();
  });
});
