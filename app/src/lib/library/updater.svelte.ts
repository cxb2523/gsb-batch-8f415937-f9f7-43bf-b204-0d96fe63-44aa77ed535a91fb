import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { saveTab } from "#lib/editor/handleSave.svelte.ts";
import { textEditor } from "#lib/editor/state/textEditor.svelte.ts";
import { jotStore } from "#lib/state/jotStore.svelte.ts";
import { popupManager } from "#lib/state/popupManager.svelte.ts";
import { settingsStore } from "#lib/state/settingsStore.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { commands, type UpdateSupport } from "#lib/tauri/bindings.ts";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "installing"
  | "error";

/*
 * Updates, from the `updater` release on GitHub (its `latest.json`, signed
 * by CI; see release.yml and updater.yml). Only for copies that can replace
 * themselves (`update_support`): the Windows installer and the AppImage.
 *
 * Nothing happens without the user: a check on start only with the
 * `update_checks` setting on (asked once on the home page), and an update is
 * downloaded and installed only from the button in Settings > About, after
 * every open note is saved.
 */
class Updater {
  support = $state<UpdateSupport>();
  status = $state<UpdateStatus>("idle");
  /** The update found by the last check, if any. */
  update = $state.raw<Update>();
  /** Download progress, 0 to 1, or undefined when the size is unknown. */
  progress = $state<number>();
  error = $state<string>();

  get supported() {
    return this.support === "supported";
  }

  /** On start, once settings are loaded. */
  async init() {
    this.support = await commands.updateSupport();
    if (this.supported && settingsStore.store.update_checks === true) await this.check(false);
  }

  /**
   * Asks the update server for a newer version. `manual`: from the button,
   * so the result is reported either way; on start, only a found update is.
   */
  async check(manual: boolean) {
    if (!this.supported || this.status === "checking" || this.status === "downloading") return;
    this.status = "checking";
    this.error = undefined;
    try {
      const update = await check();
      this.update = update ?? undefined;
      this.status = update ? "available" : "up-to-date";
      if (update && !manual)
        popupManager.add({
          type: "info",
          title: "Update available",
          message: `RedNotes Plus ${update.version} is ready to install from Settings > About.`,
        });
    } catch (e) {
      // Offline or the server unreachable: quiet on start, shown on request.
      this.status = manual ? "error" : "idle";
      this.error = String(e);
    }
  }

  /** Saves everything, downloads and installs the update, and restarts. */
  async install() {
    const update = this.update;
    if (!update || this.status === "downloading" || this.status === "installing") return;

    if (!(await saveEverything())) {
      popupManager.add({
        type: "warning",
        title: "Update not installed",
        message: "Some notes could not be saved. Save or close them, then try again.",
      });
      return;
    }

    this.status = "downloading";
    this.progress = 0;
    let total = 0;
    let received = 0;
    try {
      await update.download((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        else if (event.event === "Progress") {
          received += event.data.chunkLength;
          this.progress = total ? Math.min(1, received / total) : undefined;
        }
      });
      this.status = "installing";
      // On Windows the installer takes over here and restarts the app.
      await update.install();
      await relaunch();
    } catch (e) {
      this.status = "error";
      this.error = String(e);
    }
  }
}

/** What quitting does, regardless of the autosave setting: an update closes the app. */
async function saveEverything(): Promise<boolean> {
  textEditor.commit();
  await jotStore.save();
  await Promise.all(tabManager.tabs.map((t) => t.savePromise).filter(Boolean));
  await Promise.all(tabManager.tabs.filter((t) => t.unsaved).map((t) => saveTab(t, { silent: true })));
  return !tabManager.tabs.some((t) => t.unsaved);
}

export const updater = new Updater();
