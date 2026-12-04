<script lang="ts">
  import { IconTag, IconX } from "@tabler/icons-svelte";
  import { normalizeTags } from "#lib/library/tags.ts";

  /*
   * Editing a notebook's tags: chips with a remove button, and a field that
   * adds what is typed on Enter, comma or leaving it (suggesting tags other
   * notebooks use). Backspace in the empty field removes the last tag.
   */
  const {
    id,
    tags,
    suggestions = [],
    onChange,
  }: {
    id: string;
    tags: string[];
    /** Tags to offer while typing, e.g. those other notebooks use. */
    suggestions?: string[];
    onChange: (tags: string[]) => void;
  } = $props();

  let draft = $state("");
  const offered = $derived(suggestions.filter((s) => !tags.some((t) => t.toLowerCase() === s.toLowerCase())));

  function add() {
    const parts = draft.split(",");
    draft = "";
    const next = normalizeTags([...tags, ...parts]);
    if (next.length !== tags.length) onChange(next);
  }

  function remove(i: number) {
    onChange(tags.filter((_, j) => j !== i));
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !draft && tags.length) {
      remove(tags.length - 1);
    }
  }
</script>

<div class="flex flex-col gap-1">
  <label for={id} class="text-sm font-semibold text-content-2">Tags</label>
  <div
    class="flex flex-row flex-wrap items-center gap-1.5 min-h-11 p-1.5 rounded-xl bg-base-2 border-2 border-transparent focus-within:border-primary"
  >
    {#each tags as tag, i (tag)}
      <span class="flex flex-row items-center gap-1 h-8 pl-2.5 pr-1 rounded-lg bg-primary/15 text-primary text-sm font-semibold">
        <IconTag size={14} />
        {tag}
        <button
          type="button"
          class="w-6 h-6 grid place-items-center rounded-md hover:bg-primary/20 active:scale-90 transition-all"
          onclick={() => remove(i)}
          aria-label="Remove tag {tag}"
        >
          <IconX size={14} />
        </button>
      </span>
    {/each}
    <input
      {id}
      bind:value={draft}
      onkeydown={keydown}
      onblur={() => draft.trim() && add()}
      list="{id}-suggestions"
      class="flex-1 min-w-32 h-8 px-2 bg-transparent focus:outline-none"
      placeholder={tags.length ? "Add a tag" : "e.g. Maths, Exam"}
      autocomplete="off"
    />
    <datalist id="{id}-suggestions">
      {#each offered as s (s)}<option value={s}></option>{/each}
    </datalist>
  </div>
</div>
