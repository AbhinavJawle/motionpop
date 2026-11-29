// @vitest-environment happy-dom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  nextParam: null as string | null,
  auth: { status: 'signed-in' } as { status: string },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: h.replace }),
  useSearchParams: () => ({ get: (k: string) => (k === 'next' ? h.nextParam : null) }),
}));
vi.mock('@/lib/auth/auth-provider', () => ({ useAuth: () => h.auth }));
vi.mock('@/components/landing/pip-loop', () => ({ PipLoop: () => null }));

import { SignInScreen } from './sign-in-screen';

afterEach(() => {
  cleanup();
  h.replace.mockClear();
  h.nextParam = null;
  h.auth = { status: 'signed-in' };
});

describe('SignInScreen post-auth redirect', () => {
  it('redirects to /dashboard when ?next=/start is provided', async () => {
    h.nextParam = '/start';
    render(<SignInScreen />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('redirects to /dashboard when ?next=/start?mode=graphic is provided', async () => {
    h.nextParam = '/start?mode=graphic';
    render(<SignInScreen />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('redirects to /dashboard when no ?next is provided', async () => {
    h.nextParam = null;
    render(<SignInScreen />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledWith('/dashboard'));
  });

  it('preserves non-/start deep links such as /editor/demo', async () => {
    h.nextParam = '/editor/demo';
    render(<SignInScreen />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledWith('/editor/demo'));
  });
});
