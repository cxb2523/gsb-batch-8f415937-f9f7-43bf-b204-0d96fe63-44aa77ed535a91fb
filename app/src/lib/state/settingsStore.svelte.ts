import { commands, type Settings } from "#lib/tauri/bindings.ts";
import { Store } from "#lib/util/store.svelte.ts";

// Defaults mirror `Settings::default()` in the Rust backend so the UI has
// sensible values before `get_settings` resolves on startup.
export const settingsStore = new Store<Settings>({
  sidebar_collapsed: false,
  use_last_page_settings: true,
  colors: ["#000000", "#f22e2e", "#55ea41"],
  highlighter_colors: ["#ffe600", "#7ae25b", "#4cd6ff", "#ff6fb5", "#ff9f40"],
  shift_swaps_scroll_axes: true,
  disable_tool_switch: false,
  autosave: true,
  system_title_bar: false,
  toolbar_dock: "top",
  present_fullscreen: true,
  pen_pressure: "light",
  transform_anywhere: false,
  pen_presets: [],
  barrel_button: "lasso",
  shape_snap: true,
  dark_pages: false,
  page_dates: false,
  compact_page_list: false,
  ruler_grid: true,
  touch_draw: false,
  prompt_save_external: false,
  update_checks: null,
  attachments_own_layer: false,
  pen_size_presets: [2, 4, 8],
  highlighter_size_presets: [12, 20, 32],
  shape_size_presets: [2, 3, 6],
  version_history: true,
  version_history_days: 30,
});

/**
 * Changes some settings and persists them. The backend stores the whole
 * object and broadcasts it back via `settingsUpdate`, which keeps every
 * window in sync.
 */
export async function updateSettings(patch: Partial<Settings>) {
  const next = { ...$state.snapshot(settingsStore.store), ...patch };
  settingsStore.store = next;
  await commands.setSettings(next);
}
