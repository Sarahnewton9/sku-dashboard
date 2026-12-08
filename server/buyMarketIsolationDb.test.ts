import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { BuyMarketTotals, StoredBuyMarketQuantities } from "@shared/buyMarketTotals";
import { getSkuCompositeIdentity } from "@shared/skuCompositeIdentity";

const state = vi.hoisted(() => ({
  queues: {} as Record<string, Record<string, unknown>[][]>,
  reads: [] as Array<{ table: string; condition: SQL }>,
  writes: 0,
}));

// Replace the driver itself, not the helpers under test. This fixture only serves
// queued SELECT results; any attempt to write fails without opening a connection.
vi.mock("drizzle-orm/mysql2", () => ({
  drizzle: () => {
    const rejectWrite = () => {
      state.writes++;
      throw new Error("Writes are forbidden in buy market isolation tests");
    };
    return {
      select: () => ({
        from: (table: { [key: symbol]: string }) => ({
          where: async (condition: SQL) => {
            const name = table[Symbol.for("drizzle:Name")];
            state.reads.push({ table: name, condition });
            const rows = state.queues[name]?.shift();
            if (!rows) throw new Error(`Unexpected SELECT from ${name}`);
            return rows;
          },
        }),
      }),
      insert: rejectWrite,
      update: rejectWrite,
      delete: rejectWrite,
      transaction: rejectWrite,
    };
  },
}));

import { getAllSessionQtys, getSessionTotals } from "./db";

const dialect = new MySqlDialect();
const identity = { style: "RAVE", colour: "CLOUD", leather: "SUEDE", colour2: "", leather2: "" };
const key = getSkuCompositeIdentity(identity.style, identity.colour, identity.leather);
const session = { id: 1, name: "04.12", season: "W27" };

function item(id: number, sessionId: number, quantities: StoredBuyMarketQuantities) {
  return { id, sessionId, ...identity, ...quantities };
}

function queueTotals(sessions: Record<string, unknown>[], items: Record<string, unknown>[]) {
  // Each actual helper queries the season's sessions, then their stored items.
  state.queues.buy_sessions = [sessions, sessions];
  state.queues.buy_session_items = [items, items];
}

function expectSeasonReads(season: string, sessionIds: number[]) {
  expect(state.reads.map(read => ({
    table: read.table,
    params: dialect.sqlToQuery(read.condition).params,
  }))).toEqual([
    { table: "buy_sessions", params: [season] },
    { table: "buy_session_items", params: sessionIds },
    { table: "buy_sessions", params: [season] },
    { table: "buy_session_items", params: sessionIds },
  ]);
}

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "mysql://mock-only");
  state.queues = {};
  state.reads = [];
  state.writes = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  expect(state.writes).toBe(0);
  expect(Object.values(state.queues).every(queue => queue.length === 0)).toBe(true);
});

const overseasCases = [
  { name: "USA only", au: 0, usa: 48, nyc: 0, la: 0 },
  { name: "NYC only", au: 0, usa: 0, nyc: 7, la: 0 },
  { name: "LA only", au: 0, usa: 0, nyc: 0, la: 9 },
  { name: "USA and NYC", au: 0, usa: 48, nyc: 7, la: 0 },
  { name: "USA and LA", au: 0, usa: 48, nyc: 0, la: 9 },
  { name: "NYC and LA", au: 0, usa: 0, nyc: 7, la: 9 },
  { name: "all overseas markets", au: 0, usa: 48, nyc: 7, la: 9 },
];

async function expectSingleRowTotals(quantities: StoredBuyMarketQuantities, markets: BuyMarketTotals) {
  queueTotals([session], [item(1, session.id, quantities)]);
  const total = markets.au + markets.usa + markets.nyc + markets.la;
  expect(await getSessionTotals("W27")).toEqual({ 1: { ...markets, total } });
  expect(await getAllSessionQtys("W27")).toEqual(total === 0 ? {} : {
    [key]: {
      totalAu: markets.au, totalUsa: markets.usa, totalNyc: markets.nyc, totalLa: markets.la, total,
      sessions: [{ sessionId: 1, sessionName: "04.12", ...markets }],
    },
  });
  expectSeasonReads("W27", [1]);
}

describe("actual buy DB totals with a read-only mocked Drizzle driver", () => {
  it.each(overseasCases)("isolates $name from stale legacy qty in both totals helpers", async ({ au, usa, nyc, la }) => {
    await expectSingleRowTotals({ qty: 999, auQty: au, usaQty: usa, nycQty: nyc, laQty: la }, { au, usa, nyc, la });
  });

  it("reproduces RAVE CLOUD SUEDE AU 0 / USA 48 / legacy 48 without doubling the buy", async () => {
    await expectSingleRowTotals({ qty: 48, auQty: 0, usaQty: 48, nycQty: 0, laQty: 0 },
      { au: 0, usa: 48, nyc: 0, la: 0 });
  });

  it.each([
    { qty: 60 },
    { qty: 60, auQty: 0, usaQty: 0, nycQty: 0, laQty: 0 },
    { qty: 60, auQty: null, usaQty: null, nycQty: null, laQty: null },
    { qty: 60, auQty: NaN, usaQty: Infinity, nycQty: -Infinity, laQty: null },
  ])("preserves true unsplit legacy AU-only sessions: %j", async quantities => {
    await expectSingleRowTotals(quantities, { au: 60, usa: 0, nyc: 0, la: 0 });
  });

  it("preserves explicitly saved AU alongside overseas quantities and ignores stale qty", async () => {
    await expectSingleRowTotals({ qty: 999, auQty: 40, usaQty: 10, nycQty: 15, laQty: 5 },
      { au: 40, usa: 10, nyc: 15, la: 5 });
  });

  it.each([undefined, null, 0, NaN, Infinity, -Infinity])("does not backfill AU when AU is %s and overseas quantities exist", async auQty => {
    await expectSingleRowTotals({ qty: 60, auQty, usaQty: null, nycQty: 7, laQty: NaN },
      { au: 0, usa: 0, nyc: 7, la: 0 });
  });

  it.each([{}, { qty: 0 }, { qty: null }, { qty: NaN }, { qty: Infinity }])
    ("keeps empty/invalid rows zero in session totals and excludes them from SKU totals: %j", async quantities => {
      await expectSingleRowTotals(quantities, { au: 0, usa: 0, nyc: 0, la: 0 });
    });

  it("aggregates mixed legacy and split rows across sessions without inventing AU", async () => {
    queueTotals([session, { id: 2, name: "09.12", season: "W27" }], [
      item(1, 1, { qty: 48, auQty: 0, usaQty: 48, nycQty: 0, laQty: 0 }),
      item(2, 1, { qty: 60, auQty: 0, usaQty: 0, nycQty: 0, laQty: 0 }),
      item(3, 2, { qty: 999, auQty: 0, usaQty: 0, nycQty: 7, laQty: 9 }),
      item(4, 2, { qty: 999, auQty: 40, usaQty: 10, nycQty: 15, laQty: 0 }),
      item(5, 2, { qty: NaN, auQty: null, usaQty: NaN, nycQty: 0, laQty: undefined }),
    ]);
    expect(await getSessionTotals("W27")).toEqual({
      1: { au: 60, usa: 48, nyc: 0, la: 0, total: 108 },
      2: { au: 40, usa: 10, nyc: 22, la: 9, total: 81 },
    });
    expect(await getAllSessionQtys("W27")).toEqual({
      [key]: {
        totalAu: 100, totalUsa: 58, totalNyc: 22, totalLa: 9, total: 189,
        sessions: [
          { sessionId: 1, sessionName: "04.12", au: 0, usa: 48, nyc: 0, la: 0 },
          { sessionId: 1, sessionName: "04.12", au: 60, usa: 0, nyc: 0, la: 0 },
          { sessionId: 2, sessionName: "09.12", au: 0, usa: 0, nyc: 7, la: 9 },
          { sessionId: 2, sessionName: "09.12", au: 40, usa: 10, nyc: 15, la: 0 },
        ],
      },
    });
    expectSeasonReads("W27", [1, 2]);
  });

  it("returns empty totals without querying items when the season has no sessions", async () => {
    state.queues.buy_sessions = [[], []];
    expect(await getSessionTotals("SS26")).toEqual({});
    expect(await getAllSessionQtys("SS26")).toEqual({});
    expect(state.reads.map(read => ({ table: read.table, params: dialect.sqlToQuery(read.condition).params })))
      .toEqual([{ table: "buy_sessions", params: ["SS26"] }, { table: "buy_sessions", params: ["SS26"] }]);
  });
});
