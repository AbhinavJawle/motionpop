import { describe, expect, it } from 'vitest';
import { customPatchRejected } from './custom-gate';

const base = {
  html: '<h1 class="t">Hello</h1>',
  css: '.t{color:var(--ink)}',
  script: "const t = root.querySelector('.t');\nreturn { seek(ms) { t.style.opacity = String(Math.min(1, ms / 400)); } };",
};

describe('customPatchRejected (audit 2026-11-28)', () => {
  it('blocks an AI patch that rewrites custom code into something the lint rejects', () => {
    const script = 'return { seek() { root.textContent = String(Math.random()); } };';
    expect(customPatchRejected('custom', base, { ...base, script })).toBe(true);
    expect(customPatchRejected('custom', base, { ...base, css: '.t{animation:spin 1s infinite}' })).toBe(true);
  });

  it('lets clean code edits, non-code edits and other components through', () => {
    expect(customPatchRejected('custom', base, { ...base, html: '<h1 class="t">Ship it</h1>' })).toBe(false);
    expect(customPatchRejected('custom', base, { ...base, keyMomentMs: 500 })).toBe(false);
    expect(customPatchRejected('big-number', { script: '' }, { script: 'Math.random()' })).toBe(false);
  });
});
