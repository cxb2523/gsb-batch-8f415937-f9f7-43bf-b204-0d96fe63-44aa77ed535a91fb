import {
  IconAppWindow,
  IconDeviceFloppy,
  IconFileText,
  IconInfoCircle,
  IconPencil,
  IconPointer,
  IconPresentation,
  IconPuzzle,
} from "@tabler/icons-svelte";

/**
 * The settings categories, in the order of the settings sidebar. Each is a
 * route of its own under `routes/(dashboard)/settings/`; QuickOpen offers
 * one command per category.
 */
export const SETTINGS_CATEGORIES = [
  { route: "/(dashboard)/settings/pen", label: "Pen and touch", icon: IconPencil },
  { route: "/(dashboard)/settings/editing", label: "Editing", icon: IconPointer },
  { route: "/(dashboard)/settings/pages", label: "Pages", icon: IconFileText },
  { route: "/(dashboard)/settings/saving", label: "Saving", icon: IconDeviceFloppy },
  { route: "/(dashboard)/settings/window", label: "Window", icon: IconAppWindow },
  { route: "/(dashboard)/settings/presenting", label: "Presenting", icon: IconPresentation },
  { route: "/(dashboard)/settings/plugins", label: "Plugins", icon: IconPuzzle },
  { route: "/(dashboard)/settings/about", label: "About", icon: IconInfoCircle },
] as const;
