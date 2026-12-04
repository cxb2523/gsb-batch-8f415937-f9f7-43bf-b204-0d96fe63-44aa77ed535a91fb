import { redirect } from "@sveltejs/kit";
import { resolve } from "$app/paths";

// Settings opens on its first category.
export function load() {
  redirect(307, resolve("/(dashboard)/settings/pen"));
}
