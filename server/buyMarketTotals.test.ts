import { describe, expect, it } from "vitest";
import {
  getStoredBuyMarketTotals,
  getBuyMarketTotal,
  sumBuyMarketTotals,
  toBuyMarketTotals,
} from "@shared/buyMarketTotals";

const overseasCases = [
  { name: "USA only (RAVE CLOUD SUEDE snapshot)", usa: 48, nyc: 0, la: 0 },
  { name: "NYC only", usa: 0, nyc: 7, la: 0 },
  { name: "LA only", usa: 0, nyc: 0, la: 9 },
  { name: "USA and NYC", usa: 48, nyc: 7, la: 0 },
  { name: "USA and LA", usa: 48, nyc: 0, la: 9 },
  { name: "NYC and LA", usa: 0, nyc: 7, la: 9 },
  { name: "all overseas markets", usa: 48, nyc: 7, la: 9 },
];

describe("buy market totals", () => {
  it.each(overseasCases)("does not invent AU for $name with stale legacy qty", ({ usa, nyc, la }) => {
    const expected = { au: 0, usa, nyc, la };
    expect(getStoredBuyMarketTotals({ qty: 999, auQty: 0, usaQty: usa, nycQty: nyc, laQty: la }))
      .toEqual(expected);
    expect(getStoredBuyMarketTotals({ qty: usa + nyc + la, auQty: 0, usaQty: usa, nycQty: nyc, laQty: la }))
      .toEqual(expected);
  });

  it.each([
    { qty: 60 },
    { qty: 60, auQty: 0, usaQty: 0, nycQty: 0, laQty: 0 },
    { qty: 60, auQty: null, usaQty: null, nycQty: null, laQty: null },
    { qty: 60, auQty: undefined, usaQty: null, nycQty: 0 },
    { qty: 60, auQty: NaN, usaQty: Infinity, nycQty: -Infinity, laQty: NaN },
  ])("assigns legacy qty to AU only for a normalized unsplit row: %j", row => {
    expect(getStoredBuyMarketTotals(row)).toEqual({ au: 60, usa: 0, nyc: 0, la: 0 });
  });

  it.each([undefined, null, 0, NaN, Infinity, -Infinity])("preserves zero AU when AU is %s and an overseas market is populated", auQty => {
    expect(getStoredBuyMarketTotals({ qty: 60, auQty, usaQty: 12, nycQty: null, laQty: NaN }))
      .toEqual({ au: 0, usa: 12, nyc: 0, la: 0 });
  });

  it("preserves explicit AU rather than replacing or augmenting it with legacy qty", () => {
    expect(getStoredBuyMarketTotals({ qty: 999, auQty: 80 }))
      .toEqual({ au: 80, usa: 0, nyc: 0, la: 0 });
    expect(getStoredBuyMarketTotals({ qty: 999, auQty: 80, usaQty: 12, nycQty: 3, laQty: 4 }))
      .toEqual({ au: 80, usa: 12, nyc: 3, la: 4 });
  });

  it.each([undefined, null, {}, { qty: 0 }, { qty: null }, { qty: NaN }, { qty: Infinity }, { qty: -Infinity }])
    ("normalizes an empty or invalid legacy row to zero: %j", row => {
      expect(getStoredBuyMarketTotals(row)).toEqual({ au: 0, usa: 0, nyc: 0, la: 0 });
    });

  it("keeps finite negative quantities consistent with existing quantity normalization", () => {
    expect(getStoredBuyMarketTotals({ qty: 60, auQty: -2, usaQty: 3 }))
      .toEqual({ au: -2, usa: 3, nyc: 0, la: 0 });
    // Opposing market values do not make the row an unsplit legacy purchase.
    expect(getStoredBuyMarketTotals({ qty: 60, auQty: 0, usaQty: 3, laQty: -3 }))
      .toEqual({ au: 0, usa: 3, nyc: 0, la: -3 });
  });

  it("keeps AU, USA, NYC and LA quantities in the same total", () => {
    const totals = sumBuyMarketTotals([
      { totalAu: 15_042, totalUsa: 9_222, totalNyc: 1_554, totalLa: 1_134 },
      { totalAu: 8, totalUsa: 2, totalNyc: 1, totalLa: 4 },
    ]);

    expect(totals).toEqual({ au: 15_050, usa: 9_224, nyc: 1_555, la: 1_138 });
    expect(getBuyMarketTotal(totals)).toBe(26_967);
  });

  it("treats missing market values as zero without dropping the other stores", () => {
    expect(toBuyMarketTotals({ totalAu: 10, totalLa: 6 })).toEqual({
      au: 10,
      usa: 0,
      nyc: 0,
      la: 6,
    });
  });

  it("normalizes null and non-finite totals consistently while retaining valid markets", () => {
    const totals = sumBuyMarketTotals([
      undefined,
      null,
      { totalAu: NaN, totalUsa: 5, totalNyc: Infinity, totalLa: null },
      { totalAu: 2, totalUsa: -Infinity, totalNyc: 3, totalLa: 4 },
    ]);
    expect(totals).toEqual({ au: 2, usa: 5, nyc: 3, la: 4 });
    expect(getBuyMarketTotal(totals)).toBe(14);
    expect(sumBuyMarketTotals([])).toEqual({ au: 0, usa: 0, nyc: 0, la: 0 });
  });
});
