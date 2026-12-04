import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HandbagBuySessionRecord,
  HandbagCurrentRangeRow,
  HandbagSavedBuyRow,
} from "@shared/handbagBuySessions";

const fixture = vi.hoisted(() => ({
  expanded: null as number | null,
  sessions: [] as HandbagBuySessionRecord[] | undefined,
  items: [] as HandbagSavedBuyRow[] | undefined,
  range: [] as HandbagCurrentRangeRow[] | undefined,
  sessionsLoading: false,
  itemsLoading: false,
  rangeLoading: false,
  sessionsError: false,
  itemsError: false,
  rangeError: false,
  calls: [] as { endpoint: string; input: unknown; options: unknown }[],
  refetchSessions: vi.fn(),
  refetchItems: vi.fn(),
}));

vi.mock("react", async importOriginal => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) =>
      actual.useState(initial === null ? fixture.expanded : initial),
  };
});
vi.mock("@/lib/trpc", () => ({
  trpc: {
    handbag: {
      listSessions: {
        useQuery: (input: unknown, options: unknown) => {
          fixture.calls.push({
            endpoint: "handbag.listSessions",
            input,
            options,
          });
          return {
            data: fixture.sessions,
            isLoading: fixture.sessionsLoading,
            isError: fixture.sessionsError,
            refetch: fixture.refetchSessions,
          };
        },
      },
      listBuyItems: {
        useQuery: (input: unknown, options: unknown) => {
          fixture.calls.push({
            endpoint: "handbag.listBuyItems",
            input,
            options,
          });
          return {
            data: fixture.items,
            isLoading: fixture.itemsLoading,
            isError: fixture.itemsError,
            refetch: fixture.refetchItems,
          };
        },
      },
      listStyles: {
        useQuery: (input: unknown, options: unknown) => {
          fixture.calls.push({
            endpoint: "handbag.listStyles",
            input,
            options,
          });
          return {
            data: fixture.range,
            isLoading: fixture.rangeLoading,
            isError: fixture.rangeError,
            refetch: vi.fn(),
          };
        },
      },
    },
  },
}));

import HandbagBuySessionsPanel from "@/components/dashboard/HandbagBuySessionsPanel";

beforeAll(() => {
  vi.stubGlobal("React", React);
});
beforeEach(() => {
  Object.assign(fixture, {
    expanded: null,
    sessions: [
      {
        id: 1,
        name: "AU saved session",
        createdAt: new Date("2026-04-29T12:00:00Z"),
      },
      {
        id: 2,
        name: "US saved session",
        createdAt: new Date("2026-04-30T12:00:00Z"),
      },
    ],
    items: [
      {
        id: 1,
        sessionId: 1,
        style: "Aria",
        colour: "Black Pebble",
        auQty: 10,
        usaQty: 0,
        nycQty: 0,
      },
      {
        id: 2,
        sessionId: 2,
        style: "Aria",
        colour: "Black Pebble",
        auQty: 0,
        usaQty: 3,
        nycQty: 7,
      },
      {
        id: 3,
        sessionId: 2,
        style: "ELARA",
        colour: "VINO",
        auQty: 0,
        usaQty: 0,
        nycQty: 0,
      },
    ],
    range: [
      {
        style: "Aria",
        colour: "Black Pebble",
        material: "Soft Pebble",
        status: "active",
      },
      {
        style: "ELARA",
        colour: "VINO",
        material: "Croco",
        status: "cancelled",
      },
    ],
    sessionsLoading: false,
    itemsLoading: false,
    rangeLoading: false,
    sessionsError: false,
    itemsError: false,
    rangeError: false,
    calls: [],
  });
  vi.clearAllMocks();
});

const render = () =>
  renderToStaticMarkup(
    React.createElement(
      Router,
      { ssrPath: "/" },
      React.createElement(HandbagBuySessionsPanel)
    )
  );
const articles = (html: string) =>
  html.match(/<article\b[\s\S]*?<\/article>/g) ?? [];
const tableQuantities = (html: string) =>
  Array.from(html.matchAll(/<td\b[^>]*>([^<]*)<\/td>/g), match => match[1]);

describe("handbag sessions actual component SSR", () => {
  it("starts with no session expanded and provides entry and session-specific export actions, never an editor", () => {
    const html = render();
    expect(html).toContain("Handbag sessions are shared across seasons.");
    expect(html).toMatch(/href="\/handbags"[^>]*>[\s\S]*?Enter handbag buys/);
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
    expect(html).not.toContain('aria-expanded="true"');
    expect(html).not.toContain("<table");
    expect(html).not.toMatch(
      /<input|<form|New Session|Delete|Restore|Lock session/
    );
    expect(html).toContain(
      'aria-label="Export handbag buy sheet for AU saved session"'
    );
    expect(html).toContain(
      'aria-label="Export handbag buy sheet for US saved session"'
    );
    expect(html.match(/Export buy sheet<\/button>/g)).toHaveLength(2);
  });

  it("queries only the three handbag read endpoints, for all sessions, with fresh mount/focus reads", () => {
    render();
    const options = {
      refetchOnMount: "always",
      refetchOnWindowFocus: "always",
    };
    expect(fixture.calls).toEqual([
      { endpoint: "handbag.listSessions", input: undefined, options },
      { endpoint: "handbag.listBuyItems", input: {}, options },
      { endpoint: "handbag.listStyles", input: undefined, options },
    ]);
  });

  it("shows totals across all sessions and isolated per-session totals, three markets only", () => {
    const html = render();
    expect(html).toContain('aria-label="All saved handbag session totals"');
    expect(html).toContain(
      "2 distinct colourways · 3 saved rows · 2 rows with quantity"
    );
    const cards = articles(html);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain("US saved session");
    expect(cards[0]).toContain(
      "2 distinct colourways · 2 saved rows · 1 rows with quantity"
    );
    expect(cards[1]).toContain("AU saved session");
    expect(cards[1]).toContain(
      "1 distinct colourways · 1 saved rows · 1 rows with quantity"
    );
    for (const heading of ["AU", "USA", "NYC"])
      expect(html).toContain(`>${heading}</dt>`);
    expect(html).not.toContain(">LA<");
  });

  it("expands only the requested session and aligns saved row quantities under the three market headings", () => {
    fixture.expanded = 2;
    const html = render();
    const cards = articles(html);
    expect(cards[0]).toContain('aria-expanded="true"');
    expect(cards[1]).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="handbag-session-2-rows"');
    expect(html).toContain('id="handbag-session-2-rows"');
    for (const market of ["AU", "USA", "NYC", "Total"]) {
      expect(html).toMatch(
        new RegExp(`<th[^>]*class="[^"]*text-center[^"]*"[^>]*>${market}</th>`)
      );
    }
    expect(tableQuantities(html)).toEqual([
      "—",
      "3",
      "7",
      "10",
      "—",
      "—",
      "—",
      "—",
    ]);
    expect(html).toContain('aria-label="0 units"');
    expect(html).toMatch(/<td[^>]*text-center[^>]*tabular-nums/);
    expect(html).toContain(">Aria</span>");
    expect(html).toContain(">Black Pebble</span>");
    expect(html).not.toContain(">BLACK PEBBLE</span>");
  });

  it("keeps cancelled history and all-zero rows visible, without restoring them or losing totals", () => {
    fixture.expanded = 2;
    fixture.items![2].nycQty = 6;
    const html = render();
    expect(html).toContain(">ELARA</span>");
    expect(html).toContain(">VINO</span>");
    expect(html).toContain("Cancelled / history · saved quantities retained");
    expect(tableQuantities(html)).toEqual([
      "—",
      "3",
      "7",
      "10",
      "—",
      "—",
      "6",
      "6",
    ]);
    expect(html).not.toContain("Restore");
  });

  it("retains a missing range colour with exact saved labels and quantities, and never borrows sibling material", () => {
    fixture.expanded = 1;
    fixture.range = [
      {
        style: "Aria",
        colour: "Other colour",
        material: "DO NOT BORROW",
        status: "active",
      },
    ];
    const html = render();
    expect(html).toContain("No longer in range · saved quantities retained");
    expect(html).toContain(">Black Pebble</span>");
    expect(tableQuantities(html)).toEqual(["10", "—", "—", "10"]);
    expect(html).not.toContain("DO NOT BORROW");
  });

  it("does not fuzzy-match range metadata with different style or colour casing", () => {
    fixture.expanded = 1;
    fixture.range = [
      {
        style: "ARIA",
        colour: "BLACK PEBBLE",
        material: "WRONG IDENTITY",
        status: "cancelled",
      },
    ];
    const html = render();
    expect(html).not.toContain("WRONG IDENTITY");
    expect(html).not.toContain("Cancelled / history");
    expect(html).toContain("No longer in range");
  });

  it.each(["sessionsLoading", "itemsLoading"] as const)(
    "shows authoritative %s without false empty states or zero totals",
    field => {
      fixture[field] = true;
      fixture.sessions = [];
      fixture.items = [];
      const html = render();
      expect(html).toContain("Loading handbag buy sessions");
      expect(html).not.toContain("No handbag buy sessions yet");
      expect(html).not.toContain("All saved sessions");
      expect(html).not.toContain("Total units");
    }
  );

  it.each(["sessionsError", "itemsError"] as const)(
    "shows retry for authoritative %s even when stale cached data exists",
    field => {
      fixture[field] = true;
      const html = render();
      expect(html).toContain('role="alert"');
      expect(html).toContain("Handbag buy sessions could not be loaded.");
      expect(html).toMatch(/<button[^>]*>Retry handbag sessions<\/button>/);
      expect(html).not.toContain("All saved sessions");
      expect(html).not.toContain("No handbag buy sessions yet");
      expect(html).not.toContain("US saved session");
    }
  );

  it("does not pretend unavailable authoritative data is an empty response", () => {
    fixture.items = undefined;
    const html = render();
    expect(html).toContain("Loading handbag buy sessions");
    expect(html).not.toContain("No handbag buy sessions yet");
  });

  it("does not conceal saved buys on optional metadata failure or label them as missing", () => {
    fixture.expanded = 1;
    fixture.rangeError = true;
    const html = render();
    expect(html).toContain("Current range details could not be loaded");
    expect(html).toContain("All saved sessions");
    expect(html).toContain(">Black Pebble</span>");
    expect(html).not.toContain("No longer in range");
    expect(html).not.toContain("Current material");
    expect(tableQuantities(html)).toEqual(["10", "—", "—", "10"]);
  });

  it("shows saved buys immediately without waiting for optional range metadata", () => {
    fixture.expanded = 2;
    fixture.rangeLoading = true;
    fixture.range = undefined;
    const html = render();
    expect(html).not.toContain("Loading handbag buy sessions");
    expect(html).toContain(">VINO</span>");
    expect(html).not.toContain("No longer in range");
    expect(tableQuantities(html)).toEqual([
      "—",
      "3",
      "7",
      "10",
      "—",
      "—",
      "—",
      "—",
    ]);
  });

  it("distinguishes no saved sessions from a saved session containing no rows", () => {
    fixture.sessions = [];
    fixture.items = [];
    expect(render()).toContain("No handbag buy sessions yet");
    fixture.sessions = [
      { id: 3, name: "Empty saved session", createdAt: null },
    ];
    fixture.expanded = 3;
    const html = render();
    expect(html).toContain("No saved buy rows in this session.");
    expect(html).toContain(
      "0 distinct colourways · 0 saved rows · 0 rows with quantity"
    );
    expect(html).not.toContain("No handbag buy sessions yet");
    expect(html).toContain("Date unavailable");
  });

  it("sorts sessions by date then id descending and renders valid dateTime labels", () => {
    fixture.sessions = [
      { id: 1, name: "Oldest buy", createdAt: "2025-01-01T12:00:00Z" },
      { id: 2, name: "Same date lower id", createdAt: "2026-01-01T12:00:00Z" },
      { id: 3, name: "Same date higher id", createdAt: "2026-01-01T12:00:00Z" },
    ];
    const html = render();
    const cards = articles(html);
    expect(cards[0]).toContain("Same date higher id");
    expect(cards[1]).toContain("Same date lower id");
    expect(cards[2]).toContain("Oldest buy");
    expect(html).toContain('dateTime="2026-01-01T12:00:00.000Z"');
  });

  it("shows orphan history explicitly without making up a session or including it in valid session totals", () => {
    fixture.items!.push({
      id: 9,
      sessionId: 999,
      style: "Historical bag",
      colour: "Saved ivory",
      auQty: 80,
      usaQty: 0,
      nycQty: 0,
    });
    const html = render();
    expect(html).toContain("Saved rows without a matching session");
    expect(html).toContain(">Historical bag</span>");
    expect(html).toContain("excluded from session totals");
    expect(articles(html)).toHaveLength(2);
    expect(tableQuantities(html)).toEqual(["80", "—", "—", "80"]);
  });
});
