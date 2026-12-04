<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import {
    IconBrandGithub,
    IconCheck,
    IconCopy,
    IconDownload,
    IconInfoCircle,
    IconRefresh,
  } from "@tabler/icons-svelte";
  import Switch from "#lib/components/Switch.svelte";
  import { updater } from "#lib/library/updater.svelte.ts";
  import { parseReleaseNotes } from "#lib/library/releaseNotes.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import type { UpdateSupport } from "#lib/tauri/bindings.ts";
  import { appVersion, COMMIT, debugInfo, DEV_BUILD } from "#lib/util/buildInfo.ts";

  const UNSUPPORTED: Record<Exclude<UpdateSupport, "supported">, string> = {
    dev_build: "Development builds do not update themselves.",
    package_manager:
      "This copy was installed with your system's package manager (.deb or .rpm), which also updates it.",
    portable:
      "Portable copies do not update themselves. Download a newer release and replace the app file.",
    unsupported: "Updates are not available on this platform yet.",
  };

  const REPO = "https://github.com/RedCrafter07/notes-plus";
  const cleanCommit = COMMIT.replace(/-dirty$/, "");

  let copied = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(await debugInfo());
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      /* clipboard not available */
    }
  }
</script>

<div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
  <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
    <IconInfoCircle /> About
  </h3>
  <div class="flex flex-col gap-1">
    <span class="text-2xl font-semibold">RedNotes Plus</span>
    <span class="text-content-2">A free, offline, stylus-first notes app.</span>
  </div>
  <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 w-fit select-text">
    <dt class="text-content-3">Version</dt>
    <dd class="font-mono">{#await appVersion() then v}{v}{/await}</dd>
    <dt class="text-content-3">Commit</dt>
    <dd class="font-mono">
      {#if cleanCommit === "unknown"}
        unknown
      {:else}
        <button
          class="text-primary hover:underline"
          title="Show this commit on GitHub"
          onclick={() => openUrl(`${REPO}/commit/${cleanCommit}`)}
        >
          {COMMIT}
        </button>
      {/if}
    </dd>
    <dt class="text-content-3">Build</dt>
    <dd>
      {DEV_BUILD ? "Development" : updater.support === "portable" ? "Release (portable)" : "Release"}
    </dd>
  </dl>
  <div class="flex flex-row flex-wrap gap-2">
    <button
      class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-primary text-primary hover:bg-primary hover:text-base-1 font-semibold active:scale-95 transition-all"
      title="Version, commit, system and webview, for a bug report"
      onclick={copy}
    >
      {#if copied}<IconCheck size={20} /> Copied{:else}<IconCopy size={20} /> Copy debug info{/if}
    </button>
    <button
      class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-content-1/15 text-content-1 hover:bg-overlay/30 active:scale-95 transition-all"
      onclick={() => openUrl(REPO)}
    >
      <IconBrandGithub size={20} /> Source code
    </button>
  </div>
</div>

<div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
  <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
    <IconRefresh /> Updates
  </h3>
  {#if updater.support === undefined}
    <p class="text-content-2">…</p>
  {:else if updater.support !== "supported"}
    <p class="text-content-2">{UNSUPPORTED[updater.support]}</p>
  {:else}
    <Switch
      id="update-checks"
      label="Check for updates automatically"
      description="Looks for a new version each time the app starts and tells you when there is one. Nothing is downloaded until you choose to install it. Off: the app never contacts the internet by itself."
      checked={settingsStore.store.update_checks === true}
      onChange={(v) => updateSettings({ update_checks: v })}
    />
    <div class="flex flex-col gap-3">
      {#if updater.status === "available" || updater.status === "downloading" || updater.status === "installing"}
        {@const u = updater.update!}
        <div class="flex flex-col gap-2 p-3 rounded-xl border-2 border-primary/50 bg-primary/10">
          <span class="font-semibold">Version {u.version} is available</span>
          {#if u.body?.trim()}
            {@const notes = parseReleaseNotes(u.body)}
            <details open class="text-sm text-content-2">
              <summary class="cursor-pointer select-none font-semibold text-content-1">What's new</summary>
              <div class="mt-2 flex flex-col gap-2 max-h-64 overflow-y-auto pr-1 select-text">
                {#each notes as block}
                  {#if block.kind === "heading"}
                    <p class="text-xs font-semibold uppercase tracking-wide text-content-3 pt-1">
                      {block.text}
                    </p>
                  {:else if block.kind === "list"}
                    <ul class="list-disc pl-5 flex flex-col gap-1">
                      {#each block.items as item}
                        <li>
                          {#each item as part}
                            {#if part.kind === "bold"}
                              <strong class="font-semibold text-content-1">{part.text}</strong>
                            {:else if part.kind === "code"}
                              <code class="px-1 py-0.5 rounded bg-base-2 text-xs font-mono text-content-1">{part.text}</code>
                            {:else}
                              {part.text}
                            {/if}
                          {/each}
                        </li>
                      {/each}
                    </ul>
                  {:else}
                    <p>
                      {#each block.parts as part}
                        {#if part.kind === "bold"}
                          <strong class="font-semibold text-content-1">{part.text}</strong>
                        {:else if part.kind === "code"}
                          <code class="px-1 py-0.5 rounded bg-base-2 text-xs font-mono text-content-1">{part.text}</code>
                        {:else}
                          {part.text}
                        {/if}
                      {/each}
                    </p>
                  {/if}
                {/each}
              </div>
            </details>
          {/if}
          {#if updater.status === "available"}
            <button
              class="h-11 px-4 w-fit flex flex-row gap-2 items-center rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all"
              onclick={() => updater.install()}
            >
              <IconDownload size={20} /> Install and restart
            </button>
            <span class="text-sm text-content-3">Your open notes are saved first.</span>
          {:else}
            <div class="h-2 rounded-full bg-base-3 overflow-hidden" role="progressbar" aria-label="Update download">
              <div
                class={["h-full bg-primary transition-all", updater.progress === undefined && "animate-pulse w-full"]}
                style:width={updater.progress === undefined ? undefined : `${updater.progress * 100}%`}
              ></div>
            </div>
            <span class="text-sm text-content-2">
              {updater.status === "downloading" ? "Downloading…" : "Installing, the app restarts in a moment…"}
            </span>
          {/if}
        </div>
      {/if}
      <div class="flex flex-row flex-wrap gap-3 items-center">
        <button
          class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-primary text-primary hover:bg-primary hover:text-base-1 font-semibold active:scale-95 transition-all disabled:opacity-50 disabled:pointer-events-none"
          disabled={updater.status === "checking" || updater.status === "downloading" || updater.status === "installing"}
          onclick={() => updater.check(true)}
        >
          <IconRefresh size={20} class={updater.status === "checking" ? "animate-spin" : undefined} />
          Check for updates
        </button>
        {#if updater.status === "up-to-date"}
          <span class="flex flex-row gap-1 items-center text-content-2"><IconCheck size={18} /> You have the latest version.</span>
        {:else if updater.status === "error"}
          <span class="text-destructive text-sm select-text" title={updater.error}>
            Could not reach the update server. Are you online?
          </span>
        {/if}
      </div>
      <p class="text-sm text-content-3">
        A check is one request for a small file on GitHub, which sees your IP address and the app
        version, like any download. No account, notes or other data are sent.
      </p>
    </div>
  {/if}
</div>
