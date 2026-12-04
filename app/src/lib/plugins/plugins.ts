import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { IconPuzzle } from "@tabler/icons-svelte";
import { commandRegistry, type CommandDef } from "#lib/commands/registry.svelte.ts";
import { sidebarItems, toolbarItems, type SidebarItem, type ToolbarItem } from "#lib/slots/slots.svelte.ts";
import { popupManager, type PopupType } from "#lib/state/popupManager.svelte.ts";
import { importers } from "./importers.svelte.ts";
import type { Importer } from "./importTypes.ts";
import { commands, events, type PluginInfo } from "#lib/tauri/bindings.ts";

/*
 * Loads enabled plugins into this window. Rust decides what is enabled
 * (`plugins.rs`: only after the user confirms in the consent window), so nothing
 * here can turn a plugin on; it only follows `enabled_plugins`.
 *
 * Everything a plugin registers goes through `api` and is tracked, so
 * disabling it removes its commands and buttons without a restart.
 */

type Unregister = () => void;
type WithoutIcon<T> = Omit<T, "icon">;

/** What a plugin's `activate(api)` receives. Version 1; Step 2 grows it. */
export interface PluginApi {
  apiVersion: 1;
  plugin: { id: string; name: string; version: string };
  /** A command for shortcuts and Quick Open; its id is prefixed with the plugin's. */
  registerCommand(def: WithoutIcon<CommandDef>): Unregister;
  registerSidebarItem(item: WithoutIcon<SidebarItem>): Unregister;
  registerToolbarItem(item: WithoutIcon<ToolbarItem>): Unregister;
  /**
   * Opens files of other apps as notebooks: by drag and drop, and through
   * "Import…" (dashboard sidebar, Quick Open). See `importTypes.ts`.
   */
  registerImporter(importer: Importer): Unregister;
  notify(message: string, type?: PopupType): void;
  /** Runs when the plugin is disabled or the window closes. */
  onUnload(fn: () => void): void;
}

interface Loaded {
  info: PluginInfo;
  dispose: () => void;
}

const loaded = new Map<string, Loaded>();
let base: string | undefined;

/** `rnplugin://localhost/`, or `http://rnplugin.localhost/` on Windows and Android. */
function schemeBase() {
  return (base ??= convertFileSrc("", "rnplugin"));
}

function makeApi(info: PluginInfo, disposers: (() => void)[]): PluginApi {
  // Prefixed, so a plugin can never replace a built-in or another plugin's item.
  const own = (id: string) => `plugin:${info.id}:${id}`;
  const track = (dispose: Unregister): Unregister => {
    disposers.push(dispose);
    return dispose;
  };
  return {
    apiVersion: 1,
    plugin: { id: info.id, name: info.name, version: info.version },
    registerCommand: (def) =>
      track(commandRegistry.register({ ...def, id: own(def.id), icon: IconPuzzle })),
    registerSidebarItem: (item) =>
      track(sidebarItems.register({ ...item, id: own(item.id), icon: IconPuzzle })),
    registerToolbarItem: (item) =>
      track(toolbarItems.register({ ...item, id: own(item.id), icon: IconPuzzle })),
    registerImporter: (importer) => track(importers.register({ ...importer, id: own(importer.id) })),
    notify: (message, type = "info") => popupManager.add({ type, message, title: info.name }),
    onUnload: (fn) => void disposers.push(fn),
  };
}

function disposeAll(name: string, disposers: (() => void)[]) {
  for (const dispose of disposers.reverse()) {
    try {
      dispose();
    } catch (e) {
      console.error(`Plugin "${name}" failed while unloading`, e);
    }
  }
}

async function load(info: PluginInfo) {
  const disposers: (() => void)[] = [];
  try {
    // The query makes a re-enabled plugin load its current code, not a cached module.
    const url = `${schemeBase()}${info.id}/${info.main}?v=${Date.now()}`;
    const mod = await import(/* @vite-ignore */ url);
    const activate = mod.default ?? mod.activate;
    if (typeof activate !== "function")
      throw new Error("its main file exports no activate function (default export or `activate`)");
    const cleanup = await activate(makeApi(info, disposers));
    if (typeof cleanup === "function") disposers.push(cleanup);
    loaded.set(info.id, { info, dispose: () => disposeAll(info.name, disposers) });
  } catch (e) {
    disposeAll(info.name, disposers);
    popupManager.add({
      type: "destructive",
      message: `The plugin "${info.name}" could not start: ${e instanceof Error ? e.message : e}`,
    });
  }
}

/** Loads and unloads plugins so this window matches the enabled set. */
async function sync() {
  const enabled = await commands.enabledPlugins();
  const current = new Map(enabled.map((p) => [p.id, p.fingerprint]));
  for (const [id, plugin] of loaded) {
    // Still enabled with the same code: keep it. Changed code, confirmed
    // again, loads anew instead of the old module staying in place.
    if (current.has(id) && current.get(id) === plugin.info.fingerprint) continue;
    plugin.dispose();
    loaded.delete(id);
  }
  for (const info of enabled) if (!loaded.has(info.id)) await load(info);
}

/** Starts plugins in this window and follows later changes; returns a stop function. */
export function startPlugins(): () => void {
  let stopped = false;
  let unlisten: (() => void) | undefined;
  void sync();
  void events.pluginsChanged(getCurrentWebviewWindow()).listen(() => void sync()).then((u) => {
    if (stopped) u();
    else unlisten = u;
  });
  return () => {
    stopped = true;
    unlisten?.();
    for (const plugin of loaded.values()) plugin.dispose();
    loaded.clear();
  };
}
