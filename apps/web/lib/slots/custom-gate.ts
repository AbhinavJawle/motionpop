import { lintCustom } from '@motionpop/motion';

const CODE_KEYS = ['html', 'css', 'script'] as const;

/**
 * True when an AI patch rewrote a `custom` graphic's code (html, css or script) into something the
 * custom lint rejects (timers, randomness, network, CSS animations…). Quick edits and frame notes
 * can patch those strings directly, so they pass the same gate as a generated graphic; a patch that
 * only touches other fields, or another component, is never blocked.
 */
export function customPatchRejected(
  componentId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): boolean {
  if (componentId !== 'custom') return false;
  if (CODE_KEYS.every((k) => before[k] === after[k])) return false;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return lintCustom({ html: str(after['html']), css: str(after['css']), script: str(after['script']) }).length > 0;
}
