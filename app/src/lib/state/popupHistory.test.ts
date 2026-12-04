import { describe, expect, test } from "vitest";
import { appendNotification, defaultPopupKind, type Popup } from "./popupHistory.ts";

function make(id: string, kind: "temporary" | "permanent", type: Popup["type"] = kind === "permanent" ? "destructive" : "success"): Popup {
  return { id, kind, type, message: id, createdAt: 0, read: false };
}

describe("popupHistory", () => {
  test("defaults errors and warnings to permanent, success and info to temporary", () => {
    expect(defaultPopupKind("destructive")).toBe("permanent");
    expect(defaultPopupKind("warning")).toBe("permanent");
    expect(defaultPopupKind("success")).toBe("temporary");
    expect(defaultPopupKind("info")).toBe("temporary");
  });

  test("evicts oldest temporary entries before permanent ones when capped", () => {
    let list: Popup[] = [];
    list = appendNotification(list, make("p1", "permanent"), 3);
    list = appendNotification(list, make("t1", "temporary"), 3);
    list = appendNotification(list, make("t2", "temporary"), 3);
    list = appendNotification(list, make("t3", "temporary"), 3);
    expect(list.map((n) => n.id)).toEqual(["t3", "t2", "p1"]);
  });

  test("evicts oldest permanent entry when all entries are permanent", () => {
    let list: Popup[] = [];
    list = appendNotification(list, make("p1", "permanent"), 2);
    list = appendNotification(list, make("p2", "permanent"), 2);
    list = appendNotification(list, make("p3", "permanent"), 2);
    expect(list.map((n) => n.id)).toEqual(["p3", "p2"]);
  });
});
