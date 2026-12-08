import { describe, expect, it, vi } from "vitest";
import { createBuyQuantitySaveQueue, type BuyQuantityValues } from "@shared/buyQuantitySaveQueue";

const zero = (): BuyQuantityValues => ({ auQty: 0, usaQty: 0, nycQty: 0, laQty: 0 });
const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

describe("market quantity save queue", () => {
  it("serializes rapid USA, NYC and LA blurs without losing earlier markets or inventing AU", async () => {
    const queue = createBuyQuantitySaveQueue();
    const gates = [deferred(), deferred(), deferred()];
    const saved: BuyQuantityValues[] = [];
    const persist = vi.fn(async values => { const i = saved.length; saved.push(values); await gates[i].promise; });
    const first = queue.enqueue("W27|7|SKU", zero(), { usaQty: 11 }, persist);
    const second = queue.enqueue("W27|7|SKU", zero(), { nycQty: 12 }, persist);
    const third = queue.enqueue("W27|7|SKU", zero(), { laQty: 13 }, persist);
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
    expect(saved[0]).toEqual({ auQty: 0, usaQty: 11, nycQty: 0, laQty: 0 });
    gates[0].resolve(); await first;
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(2));
    expect(saved[1]).toEqual({ auQty: 0, usaQty: 11, nycQty: 12, laQty: 0 });
    gates[1].resolve(); await second;
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(3));
    expect(saved[2]).toEqual({ auQty: 0, usaQty: 11, nycQty: 12, laQty: 13 });
    gates[2].resolve(); await third;
  });
  it("preserves genuine AU while overseas edits are queued", async () => {
    const queue = createBuyQuantitySaveQueue();
    const persist = vi.fn(async () => {});
    await Promise.all([
      queue.enqueue("row", { ...zero(), auQty: 40 }, { usaQty: 11 }, persist),
      queue.enqueue("row", zero(), { nycQty: 12 }, persist),
      queue.enqueue("row", zero(), { laQty: 13 }, persist),
    ]);
    expect(persist.mock.calls[2][0]).toEqual({ auQty: 40, usaQty: 11, nycQty: 12, laQty: 13 });
  });
  it("retains a queued AU clear and the latest repeated market edit", async () => {
    const queue = createBuyQuantitySaveQueue();
    const saved: BuyQuantityValues[] = [];
    const persist = async (values: BuyQuantityValues) => { saved.push(values); };
    await Promise.all([
      queue.enqueue("row", { ...zero(), auQty: 40 }, { auQty: 0 }, persist),
      queue.enqueue("row", { ...zero(), auQty: 40 }, { usaQty: 11 }, persist),
      queue.enqueue("row", { ...zero(), auQty: 40 }, { usaQty: 22 }, persist),
    ]);
    expect(saved[2]).toEqual({ auQty: 0, usaQty: 22, nycQty: 0, laQty: 0 });
  });
  it.each(["W27|8|SKU", "SS26|7|SKU", "W27|7|SKU-UPPER2"])(
    "does not share pending values or block independent row %s", async otherKey => {
      const queue = createBuyQuantitySaveQueue();
      const gate = deferred();
      const first = queue.enqueue("W27|7|SKU", zero(), { usaQty: 99 }, () => gate.promise);
      const other = vi.fn(async () => {});
      await queue.enqueue(otherKey, zero(), { laQty: 13 }, other);
      expect(other).toHaveBeenCalledWith({ auQty: 0, usaQty: 0, nycQty: 0, laQty: 13 });
      gate.resolve(); await first;
    }
  );
  it("allows a later complete snapshot to recover a rejected earlier save", async () => {
    const queue = createBuyQuantitySaveQueue();
    const gate = deferred();
    const first = queue.enqueue("row", zero(), { usaQty: 11 }, () => gate.promise);
    const caught = first.catch(error => error.message);
    const later = vi.fn(async () => {});
    const second = queue.enqueue("row", zero(), { laQty: 13 }, later);
    gate.reject(new Error("offline"));
    expect(await caught).toBe("offline");
    await second;
    expect(later).toHaveBeenCalledWith({ auQty: 0, usaQty: 11, nycQty: 0, laQty: 13 });
  });
  it("uses newly fetched data after the previous queue has fully drained", async () => {
    const queue = createBuyQuantitySaveQueue();
    await queue.enqueue("row", zero(), { usaQty: 11 }, async () => {});
    const save = vi.fn(async () => {});
    await queue.enqueue("row", { auQty: 40, usaQty: 25, nycQty: 18, laQty: 0 }, { laQty: 13 }, save);
    expect(save).toHaveBeenCalledWith({ auQty: 40, usaQty: 25, nycQty: 18, laQty: 13 });
  });
  it("does not mutate query data, patches or earlier payload snapshots", async () => {
    const queue = createBuyQuantitySaveQueue();
    const base = Object.freeze({ ...zero(), auQty: 40 });
    const patch = Object.freeze({ usaQty: 11 });
    const saved: BuyQuantityValues[] = [];
    await Promise.all([
      queue.enqueue("row", base, patch, async values => { saved.push(values); }),
      queue.enqueue("row", base, { laQty: 13 }, async values => { saved.push(values); }),
    ]);
    expect(base).toEqual({ ...zero(), auQty: 40 });
    expect(patch).toEqual({ usaQty: 11 });
    expect(saved[0]).toEqual({ auQty: 40, usaQty: 11, nycQty: 0, laQty: 0 });
    expect(saved[1]).toEqual({ auQty: 40, usaQty: 11, nycQty: 0, laQty: 13 });
  });
});
