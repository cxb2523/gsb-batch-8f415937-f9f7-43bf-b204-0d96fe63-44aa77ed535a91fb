<script lang="ts">
  import FileBrowser from "#lib/components/FileBrowser.svelte";
  import NoteCard from "#lib/components/NoteCard.svelte";
  import DatePicker from "#lib/components/DatePicker.svelte";
  import JotPagePicker, { JOT_PAGE_PICKER } from "#lib/components/JotPagePicker.svelte";
  import { pinnedStore, problemsStore, recentStore } from "#lib/state/fsStore.svelte.ts";
  import { jotStore } from "#lib/state/jotStore.svelte.ts";
  import { clearRecent, openNotebook, removeRecent } from "#lib/library/actions.svelte.ts";
  import { openJotRef } from "#lib/util/notes.svelte.ts";
  import { pageDateLabel } from "#lib/editor/pageDate.ts";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import {
    IconAlertTriangle,
    IconCalendar,
    IconCheck,
    IconChevronRight,
    IconClock,
    IconFolder,
    IconLink,
    IconPencil,
    IconPinFilled,
    IconPlus,
    IconRefresh,
    IconTrash,
    IconX,
  } from "@tabler/icons-svelte";
  import { updater } from "#lib/library/updater.svelte.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";

  const recentNotes = $derived(recentStore.store);
  const pinnedNotes = $derived(pinnedStore.store);
  const grid = "grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3";
  let jotNoteInputs = $state<HTMLInputElement[]>([]);
  let editingDateId = $state<string | null>(null);
  /** The jot whose page the picker is choosing. */
  let linkingJot = $state<string>();
  const linkingRef = $derived(jotStore.store.find((j) => j.id === linkingJot)?.page_ref);
  const hasCompletedJots = $derived(jotStore.store.some((j) => j.done));
  // Jot rows use the app's icon-button and tag-chip styles (NoteCard, TagInput).
  const jotAction = "w-9 h-9 grid place-items-center rounded-lg active:scale-90 transition-all";
  const jotIdle = "text-content-3 hover:text-content-1 hover:bg-overlay/30";
  const chip = "flex flex-row items-center gap-1 h-8 pl-2.5 pr-1 rounded-lg text-sm font-semibold";
  const chipBtn = "w-6 h-6 shrink-0 grid place-items-center rounded-md active:scale-90 transition-all";
  /** For overdue dates; refreshed each minute. */
  let now = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(t);
  });

  function formatDueDate(ms: number): string {
    return pageDateLabel({ created_at: ms } as Parameters<typeof pageDateLabel>[0]) ?? new Date(ms).toLocaleDateString();
  }


  $effect(() => {
    jotStore.load();

    return () => {
      jotStore.save();
    };
  });
</script>

<div class="container mx-auto flex flex-col gap-4 h-full">
  {#if updater.supported && settingsStore.store.update_checks === null}
    <!-- Asked once; the answer can be changed in Settings > About. -->
    <div class="flex flex-row flex-wrap gap-3 items-center p-3 rounded-xl border-2 border-primary/50 bg-primary/10">
      <IconRefresh class="text-primary shrink-0" />
      <span class="flex-1 min-w-60">
        <span class="font-semibold">Check for updates when the app starts?</span>
        <span class="text-content-2">
          One small request to GitHub; nothing is installed without you. You can change this in Settings > About.
        </span>
      </span>
      <button
        class="h-10 px-4 rounded-xl bg-primary text-base-1 font-semibold active:scale-95 transition-all"
        onclick={async () => {
          await updateSettings({ update_checks: true });
          updater.check(false);
        }}
      >
        Check automatically
      </button>
      <button
        class="h-10 px-4 rounded-xl text-content-2 hover:bg-overlay/30 font-semibold active:scale-95 transition-all"
        onclick={() => updateSettings({ update_checks: false })}
      >
        Don't check
      </button>
    </div>
  {:else if updater.status === "available" && updater.update}
    <button
      class="flex flex-row gap-3 items-center p-3 rounded-xl border-2 border-primary/50 bg-primary/10 text-left hover:bg-primary/20 active:scale-[0.99] transition-all"
      onclick={() => goto(resolve("/(dashboard)/settings/about"))}
    >
      <IconRefresh class="text-primary shrink-0" />
      <span class="flex-1">
        <span class="font-semibold">RedNotes Plus {updater.update.version} is available.</span>
        <span class="text-content-2">See what's new and install it.</span>
      </span>
      <IconChevronRight class="text-content-3 shrink-0" />
    </button>
  {/if}
  {#if pinnedNotes.length > 0}
    <div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
      <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
        <IconPinFilled /> Pinned
      </h3>
      <div class={grid}>
        {#each pinnedNotes as e (e.file.path)}
          <NoteCard file={e.file} external={e.external} onclick={() => openNotebook(e.file)} />
        {/each}
      </div>
    </div>
  {/if}

  <div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
    <div class="flex flex-row items-center gap-2">
      <h3 class="text-xl flex flex-row gap-2 items-center font-semibold flex-1">
        <IconClock /> Recent files
      </h3>
      {#if recentNotes.length > 0}
        <button
          class="h-10 px-3 rounded-xl text-content-2 hover:bg-overlay/30 hover:text-content-1 active:scale-95 transition-all"
          onclick={clearRecent}
          title="Clear the list (the notebooks stay)"
        >
          Clear recent
        </button>
      {/if}
    </div>
    {#if recentNotes.length > 0}
      <div class={grid}>
        {#each recentNotes as e (e.file.path)}
          <NoteCard
            file={e.file}
            external={e.external}
            onclick={() => openNotebook(e.file)}
            onremove={() => removeRecent(e.file.path)}
          />
        {/each}
      </div>
    {:else}
      <p class="text-content-2">
        Notebooks you open show up here.
      </p>
    {/if}
  </div>

  <div class="flex flex-col gap-4 bg-base-2 p-4 rounded-xl">
    <div class="flex flex-row items-center gap-2">
      <h3 class="flex flex-row gap-2 items-center font-semibold text-xl flex-1">
        <IconPencil />
        Jot Notes
      </h3>
      {#if hasCompletedJots}
        <button
          class="flex flex-row gap-1 items-center px-3 h-10 rounded-xl text-sm text-content-2 hover:text-destructive hover:bg-destructive/10 active:scale-95 transition-all"
          onclick={() => jotStore.clearCompleted()}
          title="Remove all checked jot notes"
        >
          <IconTrash size={16} /> Clear completed
        </button>
      {/if}
      <button
        class="flex flex-row gap-1 items-center px-3 h-10 rounded-xl bg-base-1 hover:bg-overlay/30 active:scale-95 transition-all"
        onclick={() => overlayManager.setOpen("jotDown")}
      >
        <IconPlus size={18} /> Jot down
      </button>
    </div>
    {#if jotStore.store.length > 0}
      <div
        class="flex flex-col gap-2"
        onfocusout={async (e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            await jotStore.save();
          }
        }}
      >
        {#each jotStore.store as jot, i (jot.id)}
          <div class="flex flex-col gap-1.5 rounded-xl px-2 py-1.5 hover:bg-base-1/50 transition-colors">
            <div class="flex flex-row items-center gap-2">
              <button
                type="button"
                class={[
                  "w-5 h-5 shrink-0 rounded-md border-2 grid place-items-center transition-all active:scale-90",
                  jot.done
                    ? "bg-primary border-primary text-base-1"
                    : "border-content-3 hover:border-primary",
                ]}
                onclick={() => jotStore.toggleDone(jot.id)}
                aria-label={jot.done ? "Mark as incomplete" : "Mark as completed"}
                aria-pressed={jot.done}
              >
                {#if jot.done}<IconCheck size={14} stroke={3} />{/if}
              </button>
              <input
                bind:this={jotNoteInputs[i]}
                bind:value={jotStore.store[i].text}
                class={[
                  "focus:outline-none flex-1 min-w-0 bg-transparent",
                  jot.done && "line-through opacity-50",
                ]}
                onkeydown={async (e) => {
                  if (e.key === "Enter") {
                    jotStore.store.splice(i + 1, 0, {
                      id: crypto.randomUUID(),
                      text: "",
                      done: false,
                      due_at: null,
                      page_ref: null,
                    });
                    setTimeout(() => {
                      jotNoteInputs[i + 1]?.focus();
                    }, 0);
                  } else if (
                    e.key === "Backspace" &&
                    e.currentTarget.value.length === 0
                  ) {
                    e.preventDefault();
                    jotStore.store.splice(i, 1);
                    if (i !== 0) jotNoteInputs[i - 1]?.focus();
                    else jotNoteInputs[i]?.focus();
                  }
                }}
              />
              <div class="flex flex-row items-center shrink-0">
                <button
                  type="button"
                  class={[jotAction, editingDateId === jot.id ? "text-primary bg-primary/15" : jotIdle]}
                  onclick={() => (editingDateId = editingDateId === jot.id ? null : jot.id)}
                  aria-label={jot.due_at != null ? "Change the due date" : "Set a due date"}
                  aria-expanded={editingDateId === jot.id}
                  title={jot.due_at != null ? "Change the due date" : "Set a due date"}
                >
                  <IconCalendar size={18} />
                </button>
                <button
                  type="button"
                  class={[jotAction, jotIdle]}
                  onclick={() => {
                    linkingJot = jot.id;
                    editingDateId = null;
                    overlayManager.push(JOT_PAGE_PICKER);
                  }}
                  aria-label={jot.page_ref ? "Change the linked page" : "Link a page"}
                  title={jot.page_ref ? "Change the linked page" : "Link a notebook page"}
                >
                  <IconLink size={18} />
                </button>
                <button
                  type="button"
                  class={[jotAction, "text-content-3 hover:text-destructive hover:bg-destructive/10"]}
                  onclick={() => jotStore.remove(jot.id)}
                  aria-label="Delete jot note"
                  title="Delete"
                >
                  <IconX size={18} />
                </button>
              </div>
            </div>

            <!-- Chips as tags are elsewhere (TagInput): tap opens, × removes. -->
            {#if jot.page_ref || jot.due_at != null}
              <div class="flex flex-row flex-wrap items-center gap-1.5 pl-7">
                {#if jot.page_ref}
                  {@const ref = jot.page_ref}
                  <span class={[chip, "bg-primary/15 text-primary"]}>
                    <button
                      type="button"
                      class="flex flex-row items-center gap-1 min-w-0 hover:underline"
                      onclick={() => openJotRef(ref)}
                      title="Open {ref.note_title}, page {ref.page_number}"
                    >
                      <IconLink size={14} class="shrink-0" />
                      <span class="truncate max-w-52">{ref.note_title} · p. {ref.page_number}</span>
                    </button>
                    <button
                      type="button"
                      class={[chipBtn, "hover:bg-primary/20"]}
                      onclick={() => jotStore.update(jot.id, (j) => (j.page_ref = null))}
                      aria-label="Remove the linked page"
                    >
                      <IconX size={14} />
                    </button>
                  </span>
                {/if}
                {#if jot.due_at != null}
                  {@const overdue = !jot.done && jot.due_at < now}
                  <span class={[chip, overdue ? "bg-warning/15 text-warning" : "bg-primary/15 text-primary"]}>
                    <button
                      type="button"
                      class="flex flex-row items-center gap-1 hover:underline"
                      onclick={() => (editingDateId = editingDateId === jot.id ? null : jot.id)}
                      title={overdue ? "Overdue" : "Due date"}
                    >
                      <IconCalendar size={14} class="shrink-0" />
                      <span>{formatDueDate(jot.due_at)}</span>
                    </button>
                    <button
                      type="button"
                      class={[chipBtn, overdue ? "hover:bg-warning/20" : "hover:bg-primary/20"]}
                      onclick={() => jotStore.update(jot.id, (j) => (j.due_at = null))}
                      aria-label="Remove the due date"
                    >
                      <IconX size={14} />
                    </button>
                  </span>
                {/if}
              </div>
            {/if}

            {#if editingDateId === jot.id}
              <div class="pl-7 pt-1 max-w-sm">
                <DatePicker
                  label="Due date"
                  value={jot.due_at}
                  onChange={(ms) => jotStore.update(jot.id, (j) => (j.due_at = ms))}
                />
              </div>
            {/if}

          </div>
        {/each}
      </div>
    {/if}
    <JotPagePicker
      current={linkingRef}
      onPick={(ref) => {
        if (linkingJot) jotStore.update(linkingJot, (j) => (j.page_ref = ref));
      }}
    />
    <p class="opacity-50 text-sm">
      Quick thoughts that don't belong in a notebook yet. Press Ctrl+J anywhere
      to add one.
    </p>
  </div>

  <div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
    {#if problemsStore.store.length > 0}
      {@const n = problemsStore.store.length}
      <button
        class="flex flex-row gap-3 items-center p-3 rounded-xl border-2 border-destructive/60 bg-destructive/10 text-left hover:bg-destructive/20 active:scale-[0.99] transition-all"
        onclick={() => goto(resolve("/(dashboard)/problems"))}
      >
        <IconAlertTriangle class="text-destructive shrink-0" />
        <span class="flex-1">
          <span class="font-semibold">{n} {n === 1 ? "note can't" : "notes can't"} be opened.</span>
          <span class="text-content-2">See what's wrong and what you can do.</span>
        </span>
        <IconChevronRight class="text-content-3 shrink-0" />
      </button>
    {/if}
    <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
      <IconFolder /> Browse files
    </h3>
    <FileBrowser />
  </div>
</div>
