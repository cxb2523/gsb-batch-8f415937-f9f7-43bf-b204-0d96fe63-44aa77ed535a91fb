import {
  IconBooks,
  IconClockX,
  IconCopy,
  IconPin,
  IconPinnedOff,
  IconShare,
  IconCursorText,
  IconExternalLink,
  IconFolderOpen,
  IconFolderSymlink,
  IconHistory,
  IconTag,
  IconTrash,
} from "@tabler/icons-svelte";
import type { MenuItem } from "#lib/state/contextMenu.svelte.ts";
import type { File } from "#lib/tauri/bindings.ts";
import {
  duplicateNotebook,
  isPinned,
  libraryDialog,
  openForDialog,
  openNotebook,
  removeRecent,
  revealNotebook,
  setPinned,
  trashNotebook,
} from "./actions.svelte.ts";
import { showVersionHistory } from "./versions.svelte.ts";

/**
 * The context menu of a notebook (right-click, long-press, or ⋯).
 * `external`: a file outside the notebooks folder, which the library
 * commands (rename, move, tags, duplicate, trash) do not touch; it gets a
 * shorter menu with "Save to library…". `recent`: shown in Recent files,
 * so it can be removed from there.
 */
export function notebookMenu(file: File, { external = false, recent = false } = {}) {
  const pinned = isPinned(file.path);
  const common: MenuItem[] = [
    { label: "Open", icon: IconExternalLink, onSelect: () => openNotebook(file) },
    {
      label: pinned ? "Unpin" : "Pin to Home",
      icon: pinned ? IconPinnedOff : IconPin,
      onSelect: () => setPinned(file.path, !pinned),
    },
  ];
  const tail: MenuItem[] = [
    { label: "Version history…", icon: IconHistory, onSelect: () => showVersionHistory(file.path, file.title) },
    { label: "Share .rnpf…", icon: IconShare, onSelect: () => openForDialog(file, "share") },
    ...(recent
      ? [{ label: "Remove from recent", icon: IconClockX, onSelect: () => removeRecent(file.path) }]
      : []),
  ];
  if (external) {
    const items: MenuItem[] = [
      ...common,
      { label: "Save to library…", icon: IconBooks, onSelect: () => openForDialog(file, "saveToLibrary") },
      ...tail,
      { label: "Show in file manager", icon: IconFolderOpen, onSelect: () => revealNotebook(file), separator: true },
    ];
    return { title: file.title, items };
  }
  const items: MenuItem[] = [
    ...common,
    {
      label: "Rename…",
      icon: IconCursorText,
      onSelect: () => {
        libraryDialog.current = { kind: "rename", file };
      },
    },
    {
      label: "Move to folder…",
      icon: IconFolderSymlink,
      onSelect: () => {
        libraryDialog.current = { kind: "move", files: [file] };
      },
    },
    {
      label: "Tags…",
      icon: IconTag,
      onSelect: () => {
        libraryDialog.current = { kind: "tags", file };
      },
    },
    { label: "Duplicate", icon: IconCopy, onSelect: () => duplicateNotebook(file) },
    ...tail,
    {
      label: "Show in file manager",
      icon: IconFolderOpen,
      onSelect: () => revealNotebook(file),
      separator: true,
    },
    {
      label: "Move to trash",
      icon: IconTrash,
      destructive: true,
      separator: true,
      onSelect: () => trashNotebook(file),
    },
  ];
  return { title: file.title, items };
}

/** The context menu of a folder in the file browser. */
export function folderMenu(path: string, open: () => void) {
  const items: MenuItem[] = [
    { label: "Open", icon: IconFolderOpen, onSelect: open },
    {
      label: "Rename…",
      icon: IconCursorText,
      onSelect: () => {
        libraryDialog.current = { kind: "renameFolder", folder: path };
      },
    },
  ];
  return { title: path, items };
}
