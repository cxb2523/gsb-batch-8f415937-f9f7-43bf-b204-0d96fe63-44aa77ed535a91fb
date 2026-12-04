import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { saveTab } from "./handleSave.svelte";

/** Quiet time after the last change before saving. */
const DELAY_MS = 1500;

/**
 * Saves every unsaved tab shortly after it stops changing. On a tablet there
 * is no Ctrl+S, and a crash or a flat battery should cost seconds of work,
 * not a lecture.
 *
 * Call once from a component (it registers an effect).
 */
export function useAutosave() {
  $effect(() => {
    if (!settingsStore.store.autosave) return;

    // Track every tab's version and `saving` state; an edit made while a save
    // was in flight schedules a new timer as soon as that save finishes.
    const pending = tabManager.tabs.filter((t) => {
      const busy = t.saving;
      // An unfiled note (from an exported or imported file) waits for "Save to library…".
      return !busy && !t.unfiled && t.unsaved && t.version;
    });
    if (pending.length === 0) return;

    const timer = setTimeout(() => {
      for (const tab of pending) if (tab.unsaved) saveTab(tab, { silent: true, quick: true });
    }, DELAY_MS);

    return () => clearTimeout(timer);
  });
}
