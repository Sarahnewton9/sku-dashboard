import { describe, expect, it } from "vitest";
import { buildFullExportSize11Map } from "@shared/fullExportSize11";

const black = { style: "TEST", colour: "BLACK", leather: "NAPPA" };
const dove = { style: "TEST", colour: "DOVE", leather: "NAPPA" };
const yes = (sku: typeof black) => ({ ...sku, isSize11: true });
const resolve = (skus: any[], metadata: any[], parents: any[] = []) => buildFullExportSize11Map(skus, metadata, parents).get("TEST") ?? false;

describe("full export saved Size 11 resolution", () => {
  it("confirms every active colourway", () => expect(resolve([black, dove], [yes(black), yes(dove)])).toBe(true));
  it.each([false, null, undefined])("fails closed when one active colourway is %s", flag => {
    expect(resolve([black, dove], [yes(black), { ...dove, isSize11: flag }])).toBe(false);
  });
  it("does not infer an unrecorded active colourway from its sibling", () => expect(resolve([black, dove], [yes(black)])).toBe(false));
  it("does not infer an empty style", () => expect(resolve([], [yes(black)])).toBe(false));
  it("honours the existing explicit seasonal parent override", () => {
    expect(resolve([black, dove], [], [{ style: "TEST", isSize11: true }])).toBe(true);
    expect(resolve([black, dove], [yes(black), yes(dove)], [{ style: "TEST", isSize11: false }])).toBe(false);
  });
  it("falls back to all colourways only for an unset parent", () => {
    expect(resolve([black, dove], [yes(black), yes(dove)], [{ style: "TEST", isSize11: null }])).toBe(true);
    expect(resolve([black, dove], [yes(black)], [{ style: "TEST", isSize11: null }])).toBe(false);
  });
  it("uses saved source aliases rather than borrowing a displayed-name record", () => {
    const corrected = { ...black, colour: "IVORY", leather: "SUEDE", _sourceColour: "BLACK", _sourceLeather: "NAPPA" };
    expect(resolve([corrected], [yes(black), { ...corrected, isSize11: false }])).toBe(true);
    expect(resolve([corrected], [{ ...black, isSize11: false }, { ...corrected, isSize11: true }])).toBe(false);
  });
  it("normalizes blank and null Upper 2 but contradictory copies fail closed", () => {
    expect(resolve([black], [{ ...yes(black), colour2: null, leather2: null }, { ...yes(black), colour2: "", leather2: "" }])).toBe(true);
    expect(resolve([black], [yes(black), { ...black, colour2: "", leather2: "", isSize11: false }])).toBe(false);
  });
  it("keeps two different Upper 2 siblings distinct", () => {
    const first = { ...black, colour2: "ROYAL", leather2: "SUEDE" };
    const second = { ...black, colour2: "LIPSTICK", leather2: "SUEDE" };
    expect(resolve([first, second], [yes(first), yes(second)])).toBe(true);
    expect(resolve([first, second], [yes(first)])).toBe(false);
    expect(resolve([first, second], [yes(first), { ...second, isSize11: false }])).toBe(false);
  });
  it("does not borrow a different Upper 2 sibling even for a sole active variant", () => {
    const first = { ...black, colour2: "ROYAL", leather2: "SUEDE" };
    const second = { ...black, colour2: "LIPSTICK", leather2: "SUEDE" };
    expect(resolve([first], [yes(second)])).toBe(false);
  });
  it("retains legacy blank Upper 2 sizing only for an unambiguous sole physical variant", () => {
    const first = { ...black, colour2: "ROYAL", leather2: "SUEDE" };
    const second = { ...black, colour2: "LIPSTICK", leather2: "SUEDE" };
    expect(resolve([first], [yes(black)])).toBe(true);
    expect(resolve([first, second], [yes(black)])).toBe(false);
    expect(resolve([first], [yes(black), yes(second)])).toBe(false);
  });
  it("counts only the active range supplied by the export, not historical metadata", () => {
    expect(resolve([black], [yes(black), { ...dove, isSize11: false }])).toBe(true);
  });
});
