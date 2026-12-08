export type BuyQuantityValues = {
  auQty: number;
  usaQty: number;
  nycQty: number;
  laQty: number;
};

type RowQueue = {
  values: BuyQuantityValues;
  tail: Promise<void>;
};

/** Serialize full-row saves, retaining earlier typed markets while a request is in flight. */
export function createBuyQuantitySaveQueue() {
  const rows = new Map<string, RowQueue>();
  return {
    enqueue(
      key: string,
      saved: BuyQuantityValues,
      patch: Partial<BuyQuantityValues>,
      persist: (values: BuyQuantityValues) => Promise<void>,
    ): Promise<void> {
      const row = rows.get(key) ?? { values: { ...saved }, tail: Promise.resolve() };
      row.values = { ...row.values, ...patch };
      const snapshot = { ...row.values };
      // A later full snapshot includes earlier edits, so it can also recover a failed save.
      const next = row.tail.catch(() => {}).then(() => persist(snapshot));
      row.tail = next;
      rows.set(key, row);
      const release = () => {
        if (row.tail === next) rows.delete(key);
      };
      // Use both handlers rather than an unobserved rejected finally() promise.
      void next.then(release, release);
      return next;
    },
  };
}
