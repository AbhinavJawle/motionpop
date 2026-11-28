/**
 * How a circled text node reads as one visible text (frame notes, spec 29): the element that holds
 * it, or its parent when that parent is one sentence split into pieces — a word-by-word title
 * (`<span>Ship</span> <span>faster</span>`) or inline formatting inside running text
 * (`Inside the <em>White</em> House`). Sibling blocks (two badges, a stat and its unit, a kicker
 * above a title) stay separate texts: grouping them glued "SOUTH PORTICO" and "EST. 1800" into
 * one string ("SOUTH PORTICOEST. 1800") that matched nothing in the scene.
 */

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** True when `p` has a non-blank text node of its own (mixed inline content). */
function hasOwnText(p: Element): boolean {
  for (const n of Array.from(p.childNodes)) {
    if (n.nodeType === 3 && clean(n.textContent)) return true;
  }
  return false;
}

/** True when every child element of `p` is a leaf holding one word (a word-by-word split). */
function isWordSplit(p: Element): boolean {
  const kids = Array.from(p.children);
  if (kids.length < 2) return false;
  return kids.every((k) => k.children.length === 0 && !/\s/.test(clean(k.textContent)));
}

/** The element whose text is the circled text for a text node inside `el` (never above `root`). */
export function textGroupOf(el: Element, root: Element): Element {
  const p = el.parentElement;
  if (!p || p === root || !root.contains(p)) return el;
  if (clean(p.textContent).length > 80) return el;
  return hasOwnText(p) || isWordSplit(p) ? p : el;
}

/** The visible text of a group element, whitespace collapsed. */
export function groupText(el: Element): string {
  const text = clean(el.textContent);
  // A word split laid out by margins (no space text nodes) still reads as separate words.
  if (!/\s/.test(text) && isWordSplit(el)) {
    return clean(Array.from(el.children, (k) => k.textContent ?? '').join(' '));
  }
  return text;
}

/** A text under a frame note's circle and how much it is circled (see `circledScore`). */
export interface CircledText {
  text: string;
  score: number;
}

/**
 * How much a text is circled: the larger of the share of the text's box inside the circle and the
 * share of the circle on the text (a small circle on a big title). Both boxes in the same units.
 */
export function circledScore(overlapArea: number, textArea: number, circleArea: number): number {
  if (overlapArea <= 0) return 0;
  return Math.max(overlapArea / Math.max(1e-9, textArea), overlapArea / Math.max(1e-9, circleArea));
}

/** Least score for a text to count as circled; a grazed neighbour line stays out. */
export const CIRCLED_MIN_SCORE = 0.3;

/**
 * The circled texts in document order: those circled enough, or the single best one when the
 * circle only grazes texts (a loose circle still names what it is closest to).
 */
export function pickCircledTexts(cands: readonly CircledText[], max = 8): string[] {
  const kept = cands.filter((c) => c.score >= CIRCLED_MIN_SCORE);
  const list = kept.length > 0 ? kept : [...cands].sort((a, b) => b.score - a.score).slice(0, 1);
  const out: string[] = [];
  for (const c of list) {
    if (c.text && !out.includes(c.text)) out.push(c.text);
    if (out.length >= max) break;
  }
  return out;
}
