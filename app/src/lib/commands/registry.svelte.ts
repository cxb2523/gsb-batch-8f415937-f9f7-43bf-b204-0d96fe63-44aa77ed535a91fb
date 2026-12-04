import type { IconSearch } from "@tabler/icons-svelte";
import { isTypingTarget, matchesShortcut, parseShortcut, type ParsedShortcut } from "./shortcuts.ts";

export type CommandScope = "global" | "editor" | "dashboard";
export type CommandIcon = typeof IconSearch;

export interface CommandDef {
  id: string;
  /** Label shown in Quick Open (static or reactive getter). Omit for shortcut-only commands. */
  label?: string | (() => string);
  icon?: CommandIcon;
  /** One or more shortcut specs, e.g. `"Ctrl+K"` or `["Ctrl+K", "Ctrl+P"]`. */
  shortcut?: string | string[];
  /** Hint shown in Quick Open (defaults to the first shortcut). */
  shortcutLabel?: string;
  when?: CommandScope;
  /** Allow firing while focus is inside an input, textarea, select or contentEditable. */
  allowInInput?: boolean;
  /** Allow firing while a modal, overlay or the Quick Open palette is open. */
  allowInModal?: boolean;
  /** Guard checked before firing and before listing in Quick Open. */
  enabled?: () => boolean;
  /** Set `false` to keep a labelled command out of Quick Open. */
  palette?: boolean;
  run: (e?: KeyboardEvent) => unknown;
}

interface RegisteredCommand {
  def: CommandDef;
  shortcuts: ParsedShortcut[];
}

export interface KeyContext {
  scope: CommandScope;
  modalOpen: boolean;
}

/**
 * Single registry for keyboard shortcuts and Quick Open commands.
 * Replaces the split keydown listeners and duplicated command lists so every
 * shortcut has one owner, one typing/modal guard, and clean disposable
 * registration for future plugins.
 */
class CommandRegistry {
  // Raw: the list is only ever replaced, and the disposers compare entries by
  // identity, which a deep proxy would break.
  #commands = $state.raw<RegisteredCommand[]>([]);

  register(def: CommandDef): () => void {
    const specs = def.shortcut ? (Array.isArray(def.shortcut) ? def.shortcut : [def.shortcut]) : [];
    const entry: RegisteredCommand = {
      def,
      shortcuts: specs.map(parseShortcut),
    };
    this.#commands = [...this.#commands.filter((c) => c.def.id !== def.id), entry];
    return () => {
      this.#commands = this.#commands.filter((c) => c !== entry);
    };
  }

  registerMany(defs: CommandDef[]): () => void {
    const disposers = defs.map((d) => this.register(d));
    return () => {
      for (const dispose of disposers) dispose();
    };
  }

  /** Commands visible in Quick Open for `scope`, in registration order. */
  list(scope: CommandScope): CommandDef[] {
    const out: CommandDef[] = [];
    for (const { def } of this.#commands) {
      if (!def.label || def.palette === false) continue;
      const when = def.when ?? "global";
      if (when !== "global" && when !== scope) continue;
      if (def.enabled && !def.enabled()) continue;
      out.push(def);
    }
    return out;
  }

  /** Dispatches `e` to the first matching command. Returns `true` if handled. */
  handleKeydown(e: KeyboardEvent, ctx: KeyContext): boolean {
    const typing = isTypingTarget(e.target);
    for (const { def, shortcuts } of this.#commands) {
      if (shortcuts.length === 0) continue;
      const when = def.when ?? "global";
      if (when !== "global" && when !== ctx.scope) continue;
      if (ctx.modalOpen && !def.allowInModal) continue;
      if (typing && !def.allowInInput) continue;
      if (!shortcuts.some((s) => matchesShortcut(e, s))) continue;
      if (def.enabled && !def.enabled()) continue;
      e.preventDefault();
      void def.run(e);
      return true;
    }
    return false;
  }
}

export const commandRegistry = new CommandRegistry();
