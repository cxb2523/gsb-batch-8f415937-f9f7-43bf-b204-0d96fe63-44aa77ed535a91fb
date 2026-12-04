import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import {
  IconAlertTriangle,
  IconBell,
  IconClipboard,
  IconFileImport,
  IconFolder,
  IconHandFinger,
  IconHome,
  IconPlus,
  IconRuler2,
  IconSettings,
} from "@tabler/icons-svelte";
import { pickAndImport } from "#lib/editor/import/importNote.svelte.ts";
import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { importers } from "#lib/plugins/importers.svelte.ts";
import { rulerManager } from "#lib/editor/state/rulerManager.svelte.ts";
import { blockClipboard } from "#lib/state/blockClipboard.svelte.ts";
import { problemsStore } from "#lib/state/fsStore.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { commands } from "#lib/tauri/bindings.ts";
import { newNote, openNotes } from "#lib/util/notes.svelte.ts";
import { sidebarItems, toolbarItems } from "./slots.svelte.ts";

/** Registers the app's own sidebar and toolbar items; returns a disposer. */
export function registerBuiltinSlots(): () => void {
  const sidebar = sidebarItems.registerMany([
    { id: "home", order: 10, label: "Home", icon: IconHome, run: () => goto(resolve("/(dashboard)")) },
    { id: "new-notebook", order: 20, label: "New notebook", icon: IconPlus, run: () => newNote() },
    {
      id: "open-files",
      order: 30,
      label: "Open files",
      icon: IconFolder,
      run: async () => openNotes(await commands.openNotesDialog()),
    },
    {
      // Only with a plugin that imports something (`PluginApi.registerImporter`).
      id: "import",
      order: 35,
      label: "Import…",
      title: "Open notebooks of other apps",
      icon: IconFileImport,
      visible: () => importers.items.length > 0,
      run: pickAndImport,
    },
    {
      // Only shown when something is wrong, so it draws the eye.
      id: "problems",
      order: 40,
      label: "Problems",
      title: "Files that can't be opened",
      icon: IconAlertTriangle,
      alert: true,
      visible: () => problemsStore.store.length > 0,
      badge: () => ({ count: problemsStore.store.length, tone: "destructive" }),
      run: () => goto(resolve("/(dashboard)/problems")),
    },
    {
      // While tabs are open the bell sits in the tab bar instead.
      id: "notifications",
      order: 10,
      bottom: true,
      label: "Notifications",
      icon: IconBell,
      visible: () => tabManager.tabs.length === 0,
      badge: () =>
        popupManager.unreadPermanentCount > 0
          ? {
              count: popupManager.unreadPermanentCount,
              tone: popupManager.hasUnreadDestructive ? "destructive" : "warning",
            }
          : null,
      run: () => popupManager.toggleCenter(),
    },
    {
      id: "settings",
      order: 20,
      bottom: true,
      label: "Settings",
      icon: IconSettings,
      run: () => goto(resolve("/(dashboard)/settings")),
    },
  ]);

  const toolbar = toolbarItems.registerMany([
    {
      // Always there (disabled when empty), so copying does not shift the bar.
      id: "paste",
      order: 10,
      label: "Paste",
      icon: IconClipboard,
      disabled: () => !blockClipboard.blocks.length,
      title: () => {
        const n = blockClipboard.blocks.length;
        if (!n) return "Paste (copy something with the lasso first)";
        return `Paste ${n === 1 ? "the copied element" : `${n} copied elements`} (Ctrl+V)`;
      },
      run: () => blockClipboard.paste(),
    },
    {
      id: "ruler",
      order: 20,
      label: "Ruler",
      icon: IconRuler2,
      title: "Ruler: drag with one finger, turn with two (or the mouse wheel); the pen draws along it",
      active: () => rulerManager.visible,
      run: () =>
        rulerManager.toggle(
          canvasManager.translateToRelative(canvasManager.width / 2, canvasManager.height / 2),
        ),
    },
    {
      id: "touch-draw",
      order: 30,
      label: "Draw with a finger",
      icon: IconHandFinger,
      title: () =>
        settingsStore.store.touch_draw
          ? "Drawing with a finger: one finger uses the tool, two fingers move and zoom"
          : "Draw with a finger (one finger uses the tool, two fingers move and zoom)",
      active: () => settingsStore.store.touch_draw,
      run: () => updateSettings({ touch_draw: !settingsStore.store.touch_draw }),
    },
  ]);

  return () => {
    sidebar();
    toolbar();
  };
}
