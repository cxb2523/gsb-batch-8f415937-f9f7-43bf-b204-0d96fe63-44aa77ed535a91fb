/*
 * Matching for the quick-open palette. Every word of the query must appear
 * in the text in order, letter by letter (so "lec3" finds "Lecture 3"),
 * and matches are ranked by how good they look: whole-word and prefix
 * matches, letters in a row, and starts of words count most. Case and
 * accents are ignored.
 */

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const isBoundary = (text: string, i: number) => i === 0 || /[\s\-_./(·,:]/.test(text[i - 1]);

/** How well one query word matches `text` (already folded), or null if it does not. */
function wordScore(word: string, text: string): number | null {
  // A plain substring is the best case: scored by where it starts.
  const at = text.indexOf(word);
  if (at !== -1) return 10 * word.length + (at === 0 ? 20 : isBoundary(text, at) ? 12 : 0);

  // Otherwise the letters in order, greedily, rewarding runs and word starts.
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const ch of word) {
    const i = text.indexOf(ch, from);
    if (i === -1) return null;
    score += 1 + (i === previous + 1 ? 3 : 0) + (isBoundary(text, i) ? 4 : 0);
    previous = i;
    from = i + 1;
  }
  return score;
}

/** Score of `query` against `text` (higher is better), or null if it does not match. */
export function fuzzyScore(query: string, text: string): number | null {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const t = fold(text);
  let total = 0;
  for (const w of words) {
    const s = wordScore(w, t);
    if (s === null) return null;
    total += s;
  }
  // Among equals, the shorter text is the closer match.
  return total - t.length * 0.01;
}

/** The items matching `query`, best first (stable for equal scores). */
export function rank<T>(items: T[], query: string, text: (item: T) => string): T[] {
  return items
    .map((item, i) => ({ item, i, score: fuzzyScore(query, text(item)) }))
    .filter((x): x is { item: T; i: number; score: number } => x.score !== null)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.item);
}
