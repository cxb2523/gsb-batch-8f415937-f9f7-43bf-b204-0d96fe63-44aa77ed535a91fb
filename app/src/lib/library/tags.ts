/*
 * Notebook tags (`Meta.tags`). Cleaned up the same way as the backend's
 * `normalize_tags` (used when a closed notebook's tags are set): trimmed,
 * without a leading "#", no empty ones, each only once ignoring case.
 */

export function normalizeTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().replace(/^#+/, "").trim();
    if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out;
}

/** Every tag used by the notebooks, most used first (then alphabetically). */
export function allTags(files: { tags: string[] }[]): string[] {
  const counts = new Map<string, { tag: string; n: number }>();
  for (const f of files)
    for (const t of f.tags) {
      const key = t.toLowerCase();
      const c = counts.get(key);
      if (c) c.n++;
      else counts.set(key, { tag: t, n: 1 });
    }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)).map((c) => c.tag);
}

/** Whether a notebook carries `tag` (ignoring case). */
export function hasTag(file: { tags: string[] }, tag: string): boolean {
  const t = tag.toLowerCase();
  return file.tags.some((x) => x.toLowerCase() === t);
}
