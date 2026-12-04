export interface SlotItem {
  id: string;
  /** Lower comes first; built-ins use steps of 10, so others can go between. Default 1000. */
  order?: number;
}

/** `items` with `item` added in order, replacing any earlier item with its id. */
export function withItem<T extends SlotItem>(items: readonly T[], item: T): T[] {
  return [...items.filter((i) => i.id !== item.id), item].sort(
    (a, b) => (a.order ?? 1000) - (b.order ?? 1000),
  );
}
