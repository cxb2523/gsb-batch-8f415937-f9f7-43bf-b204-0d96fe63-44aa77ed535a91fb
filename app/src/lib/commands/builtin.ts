import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import {
  IconAppWindow,
  IconBell,
  IconDeviceFloppy,
  IconFileExport,
  IconFilePlus,
  IconFileTypePdf,
  IconFileImport,
  IconFolder,
  IconHome,
  IconLayoutGrid,
  IconLayoutRows,
  IconMoon,
  IconPencil,
  IconPlus,
  IconPresentation,
  IconRuler2,
  IconSettings,
  IconStar,
  IconZoomReset,
} from "@tabler/icons-svelte";
import { handleSave } from "#lib/editor/handleSave.svelte.ts";
import { pickFiles } from "#lib/editor/import/image.ts";
import { pdfImport } from "#lib/editor/import/pdfImport.svelte.ts";
import { pickAndImport } from "#lib/editor/import/importNote.svelte.ts";
import { importers } from "#lib/plugins/importers.svelte.ts";
import { canvasManager } from "#lib/editor/state/canvasManager.svelte.ts";
import { cropDialog } from "#lib/editor/state/cropDialog.svelte.ts";
import { lassoManager } from "#lib/editor/state/lassoManager.svelte.ts";
import { rulerManager } from "#lib/editor/state/rulerManager.svelte.ts";
import type { Tool } from "#lib/editor/tools/registry.ts";
import { SETTINGS_CATEGORIES } from "#lib/library/settingsCategories.ts";
import { palette } from "#lib/palette/palette.svelte.ts";
import { presenter } from "#lib/present/presenter.svelte.ts";
import { blockClipboard } from "#lib/state/blockClipboard.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { commands as backend } from "#lib/tauri/bindings.ts";
import { cycleTab, newNote, openNotes, reopenClosedTab, switchTab } from "#lib/util/notes.svelte.ts";
import { commandRegistry, type CommandDef } from "./registry.svelte.ts";

const TOOL_KEYS: [string, Tool][] = [
  ["p", "pen"],
  ["h", "highlighter"],
  ["e", "eraser"],
  ["s", "lasso"],
  ["t", "text"],
  ["g", "shape"],
];

/**
 * Registers every built-in global and editor command in the shared
 * `commandRegistry`. Editor commands are registered first so Quick Open lists
 * them ahead of global navigation commands while editing.
 */
export function registerBuiltinCommands(opts: { quit: () => Promise<void> }): () => void {
  const editorCommands: CommandDef[] = [
    {
      id: "editor.new-page",
      label: "New page",
      icon: IconFilePlus,
      when: "editor",
      run: () => contentManager.addPage(),
    },
    {
      id: "editor.pages-overview",
      label: "All pages",
      icon: IconLayoutGrid,
      shortcut: "Ctrl+G",
      when: "editor",
      allowInModal: true,
      enabled: () => !palette.open && !cropDialog.current,
      run: () => {
        if (overlayManager.has("pages")) overlayManager.closeAll();
        else overlayManager.setOpen("pages");
      },
    },
    {
      id: "editor.page-setup",
      label: "Page setup",
      icon: IconSettings,
      when: "editor",
      run: () => overlayManager.setOpen(`pagesettings-${contentManager.currentPage}`),
    },
    {
      id: "editor.bookmark",
      label: () => (contentManager.page.bookmarked ? "Remove bookmark" : "Bookmark this page"),
      icon: IconStar,
      when: "editor",
      run: () => contentManager.toggleBookmark(contentManager.currentPage),
    },
    {
      id: "editor.scroll",
      label: () => (contentManager.scroll ? "Show one page at a time" : "Scroll through pages"),
      icon: IconLayoutRows,
      when: "editor",
      run: () => canvasManager.setScroll(!contentManager.scroll),
    },
    {
      id: "editor.ruler",
      label: () => (rulerManager.visible ? "Hide ruler" : "Show ruler"),
      icon: IconRuler2,
      when: "editor",
      run: () =>
        rulerManager.toggle(
          canvasManager.translateToRelative(canvasManager.width / 2, canvasManager.height / 2),
        ),
    },
    {
      id: "editor.dark-pages",
      label: () => (settingsStore.store.dark_pages ? "Show pages light" : "Show pages dark"),
      icon: IconMoon,
      when: "editor",
      run: () => updateSettings({ dark_pages: !settingsStore.store.dark_pages }),
    },
    {
      id: "editor.import-pdf",
      label: "Import PDF…",
      icon: IconFileTypePdf,
      when: "editor",
      run: async () => {
        const [file] = await pickFiles("application/pdf,.pdf");
        if (file) await pdfImport.start(file);
      },
    },
    {
      id: "import",
      label: "Import notebook…",
      icon: IconFileImport,
      when: "global",
      enabled: () => importers.items.length > 0,
      run: pickAndImport,
    },
    {
      id: "editor.export",
      label: "Export…",
      icon: IconFileExport,
      shortcut: "Ctrl+E",
      when: "editor",
      run: () => goto(resolve("/export/[id]", { id: contentManager.id })),
    },
    {
      id: "editor.present",
      label: () => (presenter.active ? "Stop presenting" : "Present"),
      icon: IconPresentation,
      shortcut: "F5",
      when: "editor",
      // Also over overlays: unhandled, F5 reloads the webview.
      allowInModal: true,
      run: () => presenter.toggle(),
    },
    {
      id: "editor.save",
      label: "Save",
      icon: IconDeviceFloppy,
      shortcut: "Ctrl+S",
      when: "editor",
      allowInInput: true,
      allowInModal: true,
      run: () => handleSave(false),
    },
    {
      id: "editor.save-as",
      shortcut: "Ctrl+Shift+S",
      when: "editor",
      allowInInput: true,
      allowInModal: true,
      run: () => handleSave(true),
    },
    {
      id: "editor.fit-page",
      label: "Fit page to view",
      icon: IconZoomReset,
      shortcut: "Ctrl+0",
      when: "editor",
      run: () => canvasManager.fitPage(),
    },
    {
      id: "editor.copy",
      shortcut: "Ctrl+C",
      when: "editor",
      enabled: () => !!lassoManager.selection,
      run: () => blockClipboard.copy(),
    },
    {
      id: "editor.cut",
      shortcut: "Ctrl+X",
      when: "editor",
      enabled: () => !!lassoManager.selection,
      run: () => blockClipboard.cut(),
    },
    {
      id: "editor.undo",
      shortcut: "Ctrl+Z",
      when: "editor",
      // Undo a page move or delete straight from the page overview.
      allowInModal: true,
      enabled: () => !cropDialog.current && !palette.open,
      run: () => tabManager.undo(),
    },
    {
      id: "editor.redo",
      shortcut: ["Ctrl+Shift+Z", "Ctrl+Y"],
      when: "editor",
      allowInModal: true,
      enabled: () => !cropDialog.current && !palette.open,
      run: () => tabManager.redo(),
    },
    {
      id: "editor.next-page",
      shortcut: "PageDown",
      when: "editor",
      run: () => {
        contentManager.currentPage += 1;
      },
    },
    {
      id: "editor.prev-page",
      shortcut: "PageUp",
      when: "editor",
      run: () => {
        contentManager.currentPage -= 1;
      },
    },
    {
      id: "editor.delete-selection",
      shortcut: ["Delete", "Backspace"],
      when: "editor",
      enabled: () => !!lassoManager.selection,
      run: () => lassoManager.deleteSelection(),
    },
    ...TOOL_KEYS.map(
      ([key, tool]): CommandDef => ({
        id: `editor.tool.${tool}`,
        shortcut: key,
        when: "editor",
        run: () => {
          canvasManager.tool = tool;
        },
      }),
    ),
  ];

  const globalCommands: CommandDef[] = [
    {
      id: "app.escape",
      shortcut: "Escape",
      allowInInput: true,
      allowInModal: true,
      enabled: () =>
        popupManager.centerOpen || !!cropDialog.current || overlayManager.open !== undefined,
      run: () => {
        if (popupManager.centerOpen) popupManager.closeCenter();
        else if (cropDialog.current) cropDialog.close();
        else if (overlayManager.open !== undefined) overlayManager.close();
      },
    },
    {
      id: "app.quick-open",
      shortcut: ["Ctrl+K", "Ctrl+P"],
      allowInInput: true,
      allowInModal: true,
      run: () => palette.toggle(),
    },
    {
      id: "app.new-notebook",
      label: "New notebook",
      icon: IconPlus,
      shortcut: "Ctrl+N",
      allowInInput: true,
      allowInModal: true,
      run: () => newNote(),
    },
    {
      id: "app.new-window",
      label: "New window",
      icon: IconAppWindow,
      shortcut: "Ctrl+Shift+N",
      allowInInput: true,
      allowInModal: true,
      run: () => backend.openInNewWindow(null),
    },
    {
      id: "app.open-files",
      label: "Open files…",
      icon: IconFolder,
      shortcut: "Ctrl+O",
      allowInInput: true,
      allowInModal: true,
      run: async () => {
        const data = await backend.openNotesDialog();
        openNotes(data);
      },
    },
    {
      id: "app.jot-down",
      label: "Jot down",
      icon: IconPencil,
      shortcut: "Ctrl+J",
      allowInInput: true,
      allowInModal: true,
      run: () => overlayManager.setOpen("jotDown"),
    },
    {
      id: "app.notifications",
      label: "Notifications",
      icon: IconBell,
      run: () => popupManager.toggleCenter(),
    },
    {
      id: "app.home",
      label: "Home",
      icon: IconHome,
      run: () => goto(resolve("/(dashboard)")),
    },
    {
      id: "app.settings",
      label: "Settings",
      icon: IconSettings,
      shortcut: "Ctrl+,",
      allowInInput: true,
      allowInModal: true,
      run: () => goto(resolve("/(dashboard)/settings")),
    },
    ...SETTINGS_CATEGORIES.map(
      (s): CommandDef => ({
        id: `app.settings.${s.route}`,
        label: `Settings: ${s.label}`,
        icon: s.icon,
        run: () => goto(resolve(s.route)),
      }),
    ),
    {
      id: "app.quit",
      shortcut: "Ctrl+Q",
      allowInInput: true,
      allowInModal: true,
      run: () => opts.quit(),
    },
    {
      id: "tabs.next",
      shortcut: "Ctrl+Tab",
      allowInInput: true,
      allowInModal: true,
      run: () => cycleTab(1),
    },
    {
      id: "tabs.prev",
      shortcut: "Ctrl+Shift+Tab",
      allowInInput: true,
      allowInModal: true,
      run: () => cycleTab(-1),
    },
    {
      id: "tabs.close",
      shortcut: "Ctrl+W",
      allowInInput: true,
      allowInModal: true,
      enabled: () => tabManager.activeTab !== -1,
      run: () => tabManager.remove(tabManager.activeTab),
    },
    {
      id: "tabs.reopen",
      shortcut: "Ctrl+Shift+T",
      allowInInput: true,
      allowInModal: true,
      run: () => reopenClosedTab(),
    },
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(
      (n): CommandDef => ({
        id: `tabs.switch.${n}`,
        shortcut: `Ctrl+${n}`,
        allowInInput: true,
        allowInModal: true,
        enabled: () => tabManager.tabs.length > 0,
        run: () => switchTab(n === 9 ? tabManager.tabs.length - 1 : n - 1),
      }),
    ),
  ];

  return commandRegistry.registerMany([...editorCommands, ...globalCommands]);
}
