<script lang="ts">
  import { IconFileText } from "@tabler/icons-svelte";
  import Switch from "#lib/components/Switch.svelte";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
</script>

<div class="flex flex-col gap-4 p-4 rounded-xl bg-base-2">
  <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
    <IconFileText /> Pages
  </h3>
  <div class="flex gap-4 flex-col">
    <Switch
      id="use-last-page-settings"
      label="New pages copy the current page"
      description="A new page gets the size, paper and colour of the page you are on. Turn this off to always start from a blank A4 page."
      checked={settingsStore.store.use_last_page_settings}
      onChange={(v) => updateSettings({ use_last_page_settings: v })}
    />
    <Switch
      id="page-dates"
      label="Show the date on pages"
      description="Writes the day and time each page was added in its top right margin, to date your lectures. Also in exports, thumbnails and the presenter view. You can edit or set any page's date in Page setup."
      checked={settingsStore.store.page_dates}
      onChange={(v) => updateSettings({ page_dates: v })}
    />
    <Switch
      id="dark-pages"
      label="Dark pages"
      description="Shows light pages dark while you work, e.g. in a dim lecture hall: white paper turns dark grey, imported PDF pages are inverted, and dark ink is shown light. Your notes keep their colours: exports, thumbnails and the presenter view are unchanged. Ink that is hard to read on dark paper is always shown lighter."
      checked={settingsStore.store.dark_pages}
      onChange={(v) => updateSettings({ dark_pages: v })}
    />
  </div>
</div>
