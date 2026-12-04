import { describe, expect, it } from "vitest";
import {
  buildHandbagBuySessions,
  formatHandbagBuyQuantity,
  formatHandbagBuySessionDate,
  handbagBuyColourwayKey,
  summarizeHandbagBuys,
  type HandbagSavedBuyRow,
} from "@shared/handbagBuySessions";

const row = (
  id: number,
  sessionId: number,
  values: Partial<HandbagSavedBuyRow> = {}
): HandbagSavedBuyRow => ({
  id,
  sessionId,
  style: "ARIA",
  colour: "BLACK",
  auQty: 0,
  usaQty: 0,
  nycQty: 0,
  ...values,
});
const sessions = [
  { id: 1, name: "AU first", createdAt: new Date("2026-04-29T00:00:00Z") },
  { id: 2, name: "US second", createdAt: new Date("2026-04-30T00:00:00Z") },
];

describe("read-only handbag buy sessions", () => {
  it("isolates identical colourways across sessions and uses only AU, USA and NYC", () => {
    const model = buildHandbagBuySessions(sessions, [
      row(1, 1, { auQty: 10, usaQty: 2 }),
      row(2, 2, { usaQty: 3, nycQty: 7 }),
      row(3, 2, { style: "ELARA", colour: "VINO", nycQty: 4 }),
    ]);
    expect(
      model.sessions.map(session => [session.id, session.summary])
    ).toEqual([
      [
        2,
        {
          auQty: 0,
          usaQty: 3,
          nycQty: 11,
          totalUnits: 14,
          savedRowCount: 2,
          boughtRowCount: 2,
          colourwayCount: 2,
        },
      ],
      [
        1,
        {
          auQty: 10,
          usaQty: 2,
          nycQty: 0,
          totalUnits: 12,
          savedRowCount: 1,
          boughtRowCount: 1,
          colourwayCount: 1,
        },
      ],
    ]);
    expect(model.summary).toEqual({
      auQty: 10,
      usaQty: 5,
      nycQty: 11,
      totalUnits: 26,
      savedRowCount: 3,
      boughtRowCount: 3,
      colourwayCount: 2,
    });
  });

  it("retains cancelled and missing range purchases without changing quantities or saved labels", () => {
    const items = [
      row(1, 1, { auQty: 8 }),
      row(2, 1, { colour: "OLD COLOUR", nycQty: 6 }),
    ];
    const model = buildHandbagBuySessions(sessions, items, [
      {
        style: "ARIA",
        colour: "BLACK",
        material: "Pebble",
        status: "cancelled",
      },
      {
        style: "ARIA",
        colour: "NEW COLOUR",
        material: "Do not borrow",
        status: "active",
      },
    ]);
    const rows = model.sessions.find(session => session.id === 1)!.items;
    expect(rows).toEqual([
      { ...items[0], currentMaterial: "Pebble", rangeStatus: "cancelled" },
      { ...items[1], currentMaterial: null, rangeStatus: "missing" },
    ]);
    expect(model.summary.totalUnits).toBe(14);
  });

  it("matches the complete exact style and colour identity without casing, whitespace or delimiter collisions", () => {
    const items = [
      row(1, 1, { style: "Aria", colour: "Black" }),
      row(2, 1, { style: "ARIA ", colour: "BLACK" }),
      row(3, 1, { style: "A|B", colour: "C", auQty: 2 }),
      row(4, 1, { style: "A", colour: "B|C", usaQty: 3 }),
    ];
    const model = buildHandbagBuySessions(sessions, items, [
      { style: "ARIA", colour: "BLACK", material: "Not an exact match" },
      { style: "A|B", colour: "C", material: "Exact material" },
      { style: "A", colour: "B|C", material: "Other exact material" },
    ]);
    const savedRows = model.sessions.find(session => session.id === 1)!.items;
    expect(savedRows.find(item => item.id === 1)).toMatchObject({
      style: "Aria",
      colour: "Black",
      currentMaterial: null,
      rangeStatus: "missing",
    });
    expect(savedRows.find(item => item.id === 2)).toMatchObject({
      currentMaterial: null,
      rangeStatus: "missing",
    });
    expect(savedRows.find(item => item.id === 3)?.currentMaterial).toBe(
      "Exact material"
    );
    expect(savedRows.find(item => item.id === 4)?.currentMaterial).toBe(
      "Other exact material"
    );
    expect(model.summary.colourwayCount).toBe(4);
    expect(handbagBuyColourwayKey("A|B", "C")).not.toBe(
      handbagBuyColourwayKey("A", "B|C")
    );
  });

  it("does not classify rows as missing while optional metadata is unavailable", () => {
    const model = buildHandbagBuySessions(sessions, [row(1, 1, { auQty: 2 })]);
    expect(
      model.sessions.find(session => session.id === 1)!.items[0]
    ).toMatchObject({
      rangeStatus: "unavailable",
      currentMaterial: null,
      auQty: 2,
    });
    expect(model.summary.totalUnits).toBe(2);
  });

  it("keeps every zero-quantity saved row separate from the positive bought row count", () => {
    const items = [
      row(1, 1),
      row(2, 1, { colour: "IVORY", usaQty: 1 }),
      row(3, 1, { colour: "VINO", nycQty: 1 }),
    ];
    expect(summarizeHandbagBuys(items)).toEqual({
      auQty: 0,
      usaQty: 1,
      nycQty: 1,
      totalUnits: 2,
      savedRowCount: 3,
      boughtRowCount: 2,
      colourwayCount: 3,
    });
    expect(
      buildHandbagBuySessions(sessions, items).sessions.find(
        session => session.id === 1
      )!.items
    ).toHaveLength(3);
  });

  it("sorts newest first with descending id ties and unknown dates last, without mutating inputs", () => {
    const input = Object.freeze([
      { id: 2, name: "older", createdAt: "2026-01-01T00:00:00Z" },
      { id: 3, name: "tie lower", createdAt: new Date("2026-02-01T00:00:00Z") },
      { id: 4, name: "tie higher", createdAt: "2026-02-01T00:00:00Z" },
      { id: 99, name: "invalid", createdAt: "not-a-date" },
      { id: 100, name: "missing", createdAt: null },
    ]);
    expect(
      buildHandbagBuySessions(input, []).sessions.map(session => session.id)
    ).toEqual([4, 3, 2, 100, 99]);
    expect(input.map(session => session.id)).toEqual([2, 3, 4, 99, 100]);
  });

  it("sorts saved styles and colours while retaining every duplicate record and original array order", () => {
    const items = Object.freeze([
      Object.freeze(row(3, 1, { style: "ZOE", colour: "IVORY" })),
      Object.freeze(row(2, 1, { style: "ARIA", colour: "VINO" })),
      Object.freeze(row(1, 1, { style: "ARIA", colour: "BLACK" })),
      Object.freeze(row(4, 1, { style: "ARIA", colour: "BLACK" })),
    ]);
    const result = buildHandbagBuySessions(sessions, items);
    expect(
      result.sessions
        .find(session => session.id === 1)!
        .items.map(item => item.id)
    ).toEqual([1, 4, 2, 3]);
    expect(items.map(item => item.id)).toEqual([3, 2, 1, 4]);
    expect(result.summary).toMatchObject({
      savedRowCount: 4,
      colourwayCount: 3,
    });
  });

  it("retains empty sessions and has an unambiguous empty summary", () => {
    const model = buildHandbagBuySessions(sessions, [], []);
    expect(model.sessions).toHaveLength(2);
    expect(
      model.sessions.every(
        session =>
          session.items.length === 0 && session.summary.totalUnits === 0
      )
    ).toBe(true);
    expect(buildHandbagBuySessions([], [], []).summary).toEqual({
      auQty: 0,
      usaQty: 0,
      nycQty: 0,
      totalUnits: 0,
      savedRowCount: 0,
      boughtRowCount: 0,
      colourwayCount: 0,
    });
  });

  it("does not invent sessions for orphan rows or silently lose their saved quantities", () => {
    const model = buildHandbagBuySessions(
      sessions,
      [row(1, 999, { auQty: 80 }), row(2, 1, { nycQty: 2 })],
      []
    );
    expect(model.sessions.map(session => session.id)).toEqual([2, 1]);
    expect(model.summary.totalUnits).toBe(2);
    expect(model.unassignedItems).toEqual([
      expect.objectContaining({ sessionId: 999, auQty: 80 }),
    ]);
  });

  it("uses a dash for numeric zero without hiding nonzero quantities", () => {
    expect(formatHandbagBuyQuantity(0)).toBe("—");
    expect(formatHandbagBuyQuantity(1234)).toBe("1,234");
  });

  it("formats valid dates for display and gracefully identifies missing or invalid dates", () => {
    const date = formatHandbagBuySessionDate("2026-04-30T12:00:00Z");
    expect(date.dateTime).toBe("2026-04-30T12:00:00.000Z");
    expect(date.label).toMatch(/2026/);
    expect(formatHandbagBuySessionDate(null)).toEqual({
      label: "Date unavailable",
    });
    expect(formatHandbagBuySessionDate("invalid")).toEqual({
      label: "Date unavailable",
    });
  });
});
