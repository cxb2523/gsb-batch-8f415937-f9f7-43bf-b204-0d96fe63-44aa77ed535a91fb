import { getVersion } from "@tauri-apps/api/app";

/** Set by `define` in `vite.config.ts`. */
declare const __COMMIT__: string;

/** The commit this build was made from; `-dirty` with uncommitted changes. */
export const COMMIT: string = __COMMIT__;
/** A `bun tauri dev` build rather than an installed one. */
export const DEV_BUILD: boolean = import.meta.env.DEV;

let version: Promise<string> | undefined;

/** The app version from `tauri.conf.json`, as shipped. */
export function appVersion(): Promise<string> {
  return (version ??= getVersion().catch(() => "unknown"));
}

/** One line for error reports and the About page, e.g. "0.1.0-alpha.4 (a1b2c3d)". */
export async function versionLine(): Promise<string> {
  return `${await appVersion()} (${COMMIT}${DEV_BUILD ? ", dev" : ""})`;
}

/**
 * What a bug report needs: version, commit, and the user agent, which names
 * the OS and the webview (WebView2's Chromium/Edge version, or WebKitGTK).
 */
export async function debugInfo(): Promise<string> {
  return [
    `RedNotes Plus ${await appVersion()}`,
    `Commit: ${COMMIT}`,
    `Build: ${DEV_BUILD ? "development" : "release"}`,
    `User agent: ${navigator.userAgent}`,
  ].join("\n");
}
