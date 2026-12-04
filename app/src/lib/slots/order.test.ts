import { describe, expect, it } from "vitest";
import { withItem } from "./order.ts";

describe("withItem", () => {
  it("orders items, with unordered ones last", () => {
    let items: { id: string; order?: number }[] = [];
    for (const item of [{ id: "plugin" }, { id: "b", order: 20 }, { id: "a", order: 10 }])
      items = withItem(items, item);
    expect(items.map((i) => i.id)).toEqual(["a", "b", "plugin"]);
  });

  it("replaces an item added again under the same id", () => {
    const items = withItem([{ id: "a", order: 10 }], { id: "a", order: 30 });
    expect(items).toEqual([{ id: "a", order: 30 }]);
  });

  it("keeps the order of items with the same order value", () => {
    const items = withItem(withItem([], { id: "x" }), { id: "y" });
    expect(items.map((i) => i.id)).toEqual(["x", "y"]);
  });
});
