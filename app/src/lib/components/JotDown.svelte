<script lang="ts">
  import { page } from "$app/state";
  import { overlayManager } from "#lib/state/overlayManager.svelte.ts";
  import { IconCalendar, IconLink, IconPencil } from "@tabler/icons-svelte";
  import Input from "./Input.svelte";
  import Overlay from "./Overlay.svelte";
  import DatePicker from "./DatePicker.svelte";
  import { jotStore } from "#lib/state/jotStore.svelte.ts";
  import { tabManager } from "#lib/state/tabManager.svelte.ts";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import type { JotPageRef } from "#lib/tauri/bindings.ts";

  let visible = $derived(overlayManager.open === "jotDown");
  // As the app's other text buttons; on = primary tint, like a selected tag.
  const toggle =
    "flex flex-row items-center gap-2 px-3 h-10 rounded-xl text-sm font-semibold transition-all active:scale-95";
  const toggleOn = "bg-primary/15 text-primary";
  const toggleOff = "text-content-2 hover:bg-overlay/30 hover:text-content-1";
  let note = $state("");
  let input = $state<HTMLInputElement>();
  /** Opt-in: off by default; Alt+L or the toggle button links the current editor page. */
  let linkPage = $state(false);
  let showDate = $state(false);
  let dueAt = $state<number | null>(null);

  const activeTab = $derived(tabManager.tab);
  /** The page in view, offered only over the editor (not from the dashboard). */
  const currentRef = $derived.by((): JotPageRef | null => {
    if (!activeTab || !page.route.id?.startsWith("/edit")) return null;
    return {
      path: activeTab.path ?? "",
      note_id: activeTab.note.meta.id,
      note_title: activeTab.note.meta.title || "Untitled",
      page_id: contentManager.page.id,
      page_number: contentManager.currentPage + 1,
    };
  });

  $effect(() => {
    if (!visible) return;
    linkPage = false;
    showDate = false;
    dueAt = null;
    input?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "l" && currentRef) {
        e.preventDefault();
        linkPage = !linkPage;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const closeCb = () => {
    overlayManager.close();
  };

  async function submit(text: string) {
    if (!text.trim()) return;
    await jotStore.add(text, {
      due_at: dueAt,
      page_ref: linkPage && currentRef ? currentRef : null,
    });
    note = "";
    linkPage = false;
    showDate = false;
    dueAt = null;
    overlayManager.close();
  }
</script>

<Overlay title="Jot Down" {closeCb} {visible} minHeight>
  <form
    class="flex flex-col gap-3"
    onsubmit={async (e) => {
      e.preventDefault();
      await submit(note);
    }}
  >
    <Input
      tabIndex={0}
      bind:component={input}
      bind:value={note}
      id="note"
      placeholder="Very important"
    >
      <button
        class="aspect-square items-center flex flex-row gap-4 justify-center focus:outline-none border-success text-success border-2 hover:text-success-content hover:bg-success focus:bg-success/10 active:scale-95 transition-all p-2 rounded-xl cursor-pointer"
        aria-label="Add jot note"
      >
        <IconPencil />
      </button>
    </Input>

    <div class="flex flex-row flex-wrap items-center gap-2">
      {#if currentRef}
        <button
          type="button"
          class={[toggle, linkPage ? toggleOn : toggleOff]}
          onclick={() => (linkPage = !linkPage)}
          aria-pressed={linkPage}
          title="Link to current page (Alt+L)"
        >
          <IconLink size={18} />
          <span class="truncate max-w-52">
            {currentRef.note_title} · p. {currentRef.page_number}
          </span>
        </button>
      {/if}

      <button
        type="button"
        class={[toggle, showDate || dueAt !== null ? toggleOn : toggleOff]}
        onclick={() => (showDate = !showDate)}
        aria-pressed={showDate}
      >
        <IconCalendar size={18} />
        <span>{dueAt !== null ? "Due date set" : "Due date"}</span>
      </button>
    </div>

    {#if showDate}
      <DatePicker
        label="Due date"
        value={dueAt}
        onChange={(ms) => {
          dueAt = ms;
        }}
      />
    {/if}
  </form>
</Overlay>
