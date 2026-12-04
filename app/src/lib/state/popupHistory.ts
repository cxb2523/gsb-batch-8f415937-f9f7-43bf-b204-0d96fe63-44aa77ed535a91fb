export type PopupType = "success" | "destructive" | "info" | "warning";
export type PopupKind = "temporary" | "permanent";

export interface PopupAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface Popup {
  id: string;
  type: PopupType;
  kind: PopupKind;
  title?: string;
  message: string;
  createdAt: number;
  read: boolean;
  action?: PopupAction;
}

export type PopupInput = Omit<Popup, "id" | "kind" | "createdAt" | "read"> & {
  kind?: PopupKind;
};

export const MAX_NOTIFICATIONS = 50;

export function defaultPopupKind(type: PopupType): PopupKind {
  return type === "destructive" || type === "warning" ? "permanent" : "temporary";
}

/**
 * Prepends a notification and trims the list to `cap`, dropping the oldest
 * temporary entries first so permanent errors/warnings are not pushed out by
 * routine toasts.
 */
export function appendNotification(list: Popup[], item: Popup, cap = MAX_NOTIFICATIONS): Popup[] {
  const next = [item, ...list];
  if (next.length <= cap) return next;

  const out = next.slice();
  while (out.length > cap) {
    let dropAt = -1;
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i].kind === "temporary") {
        dropAt = i;
        break;
      }
    }
    out.splice(dropAt === -1 ? out.length - 1 : dropAt, 1);
  }
  return out;
}
