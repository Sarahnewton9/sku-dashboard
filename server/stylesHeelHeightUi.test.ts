import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSkuCompositeIdentity } from "@shared/skuCompositeIdentity";

type RawSku = {
  style: string;
  colour: string;
  leather: string;
  is_new: boolean;
  is_core?: boolean;
};
type SavedSkuMeta = {
  style: string;
  colour: string;
  leather: string;
  isSize11?: boolean | null;
};
type SavedCustomStyle = {
  id: number;
  style: string;
  lastName: string;
  category: string;
  isSize11?: boolean | null;
};
type StyleDetails = { last: string; category: string };
// Deliberately include malformed saved values: render must not coerce them.
type SavedHeelHeight = { lastName: string; heelHeightCm: unknown };
type QueryCall = { name: string; input: unknown; options: unknown };
type MutationCall = { name: string; method: string; args: unknown[] };

const fixture = vi.hoisted(() => ({
  rawSkus: [] as RawSku[],
  skuMeta: [] as SavedSkuMeta[],
  customStyleRows: [] as SavedCustomStyle[],
  styleDetails: {} as Record<string, StyleDetails>,
  heelData: [] as SavedHeelHeight[],
  cancelledSet: new Set<string>(),
  quantities: {} as Record<string, { totalAu: number }>,
  filter: "all",
  newness: "All",
  size11Only: false,
  expandedStyle: null as string | null,
  stateCall: 0,
  endpointCalls: [] as QueryCall[],
  mutationCalls: [] as MutationCall[],
  invalidationCalls: [] as string[],
}));

// Keep the established filter/expansion slots from stylesSize11Ui.test.ts.
// The component itself, React state and memoization, and its JSX remain real.
vi.mock("react", async importOriginal => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: any) => {
      const index = fixture.stateCall++;
      const overrides: Record<number, unknown> = {
        2: fixture.newness,
        3: fixture.filter,
        8: fixture.size11Only,
        19: fixture.expandedStyle,
      };
      return actual.useState(index in overrides ? overrides[index] : initial);
    },
  };
});
vi.stubGlobal("React", React);
vi.mock("@/contexts/SeasonContext", () => ({
  useSeason: () => ({ season: "W27" }),
}));
vi.mock("@/hooks/useCancelledStyles", () => ({
  useCancelledStyles: () => ({ cancelledSet: fixture.cancelledSet, raw: [] }),
}));
vi.mock("@/hooks/useStyleCategories", () => ({
  useStyleCategories: () => ({
    getCategory: (_: unknown, category: string) => category,
    getTrendFlag: () => null,
    getTrends: () => [],
    allTrends: [],
  }),
}));
vi.mock("@/hooks/useCustomSkus", () => ({
  useCustomSkus: () => {
    const styleNames = new Set([
      ...fixture.rawSkus.map(sku => sku.style),
      ...fixture.customStyleRows.map(row => row.style),
    ]);
    return {
      customStyleRows: fixture.customStyleRows,
      customSkus: [],
      mergedRawSkus: fixture.rawSkus,
      mergedStyles: Array.from(styleNames).map(style => {
        const skus = fixture.rawSkus.filter(sku => sku.style === style);
        const parent = fixture.customStyleRows.find(row => row.style === style);
        const details = fixture.styleDetails[style];
        return {
          style,
          last: details?.last ?? parent?.lastName ?? "TEST LAST",
          category: details?.category ?? parent?.category ?? "DRESS SHOE",
          leathers: Array.from(new Set(skus.map(sku => sku.leather))),
          colours: skus.map(sku => sku.colour),
          totalSKUs: skus.length,
          newSKUs: skus.filter(sku => sku.is_new).length,
          existingSKUs: skus.filter(sku => !sku.is_new).length,
          hasNew: skus.some(sku => sku.is_new),
          isAllNew: skus.length > 0 && skus.every(sku => sku.is_new),
          _isCustomStyle: Boolean(parent),
        };
      }),
      refetch: vi.fn(),
      refetchImageOverrides: vi.fn(),
      refetchCustomStyles: vi.fn(),
    };
  },
}));
vi.mock("@/lib/trpc", () => {
  const endpoint = (path: string[] = []): any =>
    new Proxy(
      {},
      {
        get: (_, key: string) => {
          if (key === "useUtils") return () => endpoint();
          if (key === "useMutation")
            return () => ({
              mutate: vi.fn((...args: unknown[]) => {
                fixture.mutationCalls.push({
                  name: path.join("."),
                  method: "mutate",
                  args,
                });
              }),
              mutateAsync: vi.fn(async (...args: unknown[]) => {
                fixture.mutationCalls.push({
                  name: path.join("."),
                  method: "mutateAsync",
                  args,
                });
              }),
              isPending: false,
            });
          if (key === "useQuery")
            return (input?: unknown, options?: unknown) => {
              const name = path.join(".");
              fixture.endpointCalls.push({ name, input, options });
              const data: Record<string, unknown> = {
                "heelHeight.getAll": fixture.heelData,
                "sku.getAll": fixture.skuMeta,
                "buy.getAllSessionQtys": fixture.quantities,
                "buy.getActive": null,
              };
              return {
                data: name in data ? data[name] : [],
                isLoading: false,
                isError: false,
                refetch: vi.fn(),
              };
            };
          if (key === "invalidate")
            return vi.fn(() => {
              fixture.invalidationCalls.push(path.join("."));
            });
          return endpoint([...path, key]);
        },
      }
    );
  return { trpc: endpoint() };
});
vi.mock("@/components/dashboard/SkuDetailPanel", () => ({
  default: () => null,
}));
vi.mock("@/components/dashboard/StylePricingCard", () => ({
  StylePricingCard: () => null,
}));
vi.mock("@/components/dashboard/LastMeasurementsPanel", () => ({
  LastMeasurementsPanel: () => null,
}));
vi.mock("@/components/dashboard/CostRequestImportDialog", () => ({
  CostRequestImportDialog: () => null,
}));
vi.mock("@/components/dashboard/BuySessionBar", () => ({
  default: () => null,
}));
vi.mock("@/components/dashboard/EmailExportDialog", () => ({
  EmailExportDialog: () => null,
}));

import StylesTab from "@/components/dashboard/StylesTab";

function rawSku(style: string, colour = "BLACK", isNew = true): RawSku {
  return { style, colour, leather: "NAPPA", is_new: isNew };
}
function render(): string {
  fixture.stateCall = 0;
  return renderToStaticMarkup(React.createElement(StylesTab));
}
function styleRow(html: string, style: string): string {
  const row = html
    .match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)
    ?.find(candidate => candidate.includes(`>${style}</span>`));
  expect(row, `expected a rendered style row for ${style}`).toBeDefined();
  return row!;
}
function nameCell(html: string, style: string): string {
  const cell = styleRow(html, style).match(/<td\b[^>]*>[\s\S]*?<\/td>/)?.[0];
  expect(cell, `expected the first name cell for ${style}`).toBeDefined();
  return cell!;
}
function expectHeight(
  html: string,
  style: string,
  last: string,
  height: number | null
): void {
  const cell = nameCell(html, style);
  const span = cell
    .match(/<span\b[^>]*>[\s\S]*?<\/span>/g)
    ?.find(candidate =>
      candidate.includes(`data-heel-height-style="${style}"`)
    );
  expect(
    span,
    "heel height belongs in the first cell below the style name"
  ).toBeDefined();
  expect(span).toContain(
    `title="${height === null ? "Heel height not yet recorded for" : "Heel height for"} ${last}"`
  );
  expect(span).toContain(
    `>Heel ${height === null ? "—" : `${height} cm`}</span>`
  );
  expect(span).not.toMatch(
    /aria-hidden="true"|display:\s*none|visibility:\s*hidden/
  );
  expect(cell.indexOf(`data-heel-height-style="${style}"`)).toBeGreaterThan(
    cell.indexOf(`>${style}</span>`)
  );
  expect(html.split(`data-heel-height-style="${style}"`)).toHaveLength(2);
}
function expectLastHeight(
  html: string,
  last: string,
  height: number | null
): void {
  const span = html
    .match(/<span\b[^>]*>[\s\S]*?<\/span>/g)
    ?.find(candidate => candidate.includes(`data-heel-height-last="${last}"`));
  if (height === null) {
    expect(span).toBeUndefined();
    return;
  }
  expect(span).toContain(`>${height} cm</span>`);
  expect(html.split(`data-heel-height-last="${last}"`)).toHaveLength(2);
}
function expectNoStyle(html: string, style: string): void {
  expect(html).not.toContain(`>${style}</span>`);
  expect(html).not.toContain(`data-heel-height-style="${style}"`);
}

beforeEach(() =>
  Object.assign(fixture, {
    rawSkus: [],
    skuMeta: [],
    customStyleRows: [],
    styleDetails: {},
    heelData: [],
    cancelledSet: new Set<string>(),
    quantities: {},
    filter: "all",
    newness: "All",
    size11Only: false,
    expandedStyle: null,
    stateCall: 0,
    endpointCalls: [],
    mutationCalls: [],
    invalidationCalls: [],
  })
);

describe("By Style saved last-level heel height UI", () => {
  it("shows the same saved height on every collapsed style on a last, including a custom style without colourways", () => {
    fixture.rawSkus = [rawSku("ALPHA"), rawSku("BETA"), rawSku("GAMMA")];
    fixture.customStyleRows = [
      {
        id: 1,
        style: "EMPTY-CUSTOM",
        lastName: "TEST LAST",
        category: "DRESS SHOE",
      },
    ];
    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: 8.5 }];

    const html = render();
    for (const style of ["ALPHA", "BETA", "GAMMA", "EMPTY-CUSTOM"]) {
      expectHeight(html, style, "TEST LAST", 8.5);
      expect(nameCell(html, style)).toMatch(
        /data-heel-height-style="[^"]+"[^>]*class="[^"]*w-full/
      );
    }
    expectLastHeight(html, "TEST LAST", 8.5);
    expect(html).not.toContain("Add colour");
  });

  it("shows recorded heights for sandals, shoes, wedges, casual flats and every boot category without a category gate", () => {
    const categories = [
      "DRESS SANDAL",
      "DRESS SHOE",
      "CASUAL WEDGE",
      "CASUAL FLAT",
      "DRESS ANKLE BOOT",
      "CASUAL BOOT CALF",
      "DRESS BOOT LONG",
    ];
    fixture.rawSkus = categories.map((_, index) => rawSku(`CATEGORY-${index}`));
    fixture.styleDetails = Object.fromEntries(
      categories.map((category, index) => [
        `CATEGORY-${index}`,
        { last: "ALL CATEGORIES", category },
      ])
    );
    fixture.heelData = [{ lastName: "ALL CATEGORIES", heelHeightCm: 6.25 }];

    const html = render();
    categories.forEach((category, index) => {
      expect(styleRow(html, `CATEGORY-${index}`)).toContain(
        `>${category}</span>`
      );
      expectHeight(html, `CATEGORY-${index}`, "ALL CATEGORIES", 6.25);
    });
    expectLastHeight(html, "ALL CATEGORIES", 6.25);
  });

  it("normalizes trim and case on both saved and current last names without changing displayed last labels", () => {
    fixture.rawSkus = [rawSku("NORMALIZED"), rawSku("NORMALIZED-SIBLING")];
    fixture.styleDetails = {
      NORMALIZED: { last: "  TeSt LaSt  ", category: "DRESS SHOE" },
      "NORMALIZED-SIBLING": { last: "test last", category: "CASUAL FLAT" },
    };
    fixture.heelData = [{ lastName: " test LAST ", heelHeightCm: 7.5 }];

    const html = render();
    expectHeight(html, "NORMALIZED", "  TeSt LaSt  ", 7.5);
    expectHeight(html, "NORMALIZED-SIBLING", "test last", 7.5);
    expectLastHeight(html, "  TeSt LaSt  ", 7.5);
    expectLastHeight(html, "test last", 7.5);
  });

  it("distinguishes a saved numeric zero from an unrecorded height rather than inferring missing as zero", () => {
    fixture.rawSkus = [rawSku("ZERO"), rawSku("MISSING")];
    fixture.styleDetails = {
      ZERO: { last: "ZERO LAST", category: "CASUAL FLAT" },
      MISSING: { last: "MISSING LAST", category: "DRESS SHOE" },
    };
    fixture.heelData = [{ lastName: "ZERO LAST", heelHeightCm: 0 }];

    const html = render();
    expectHeight(html, "ZERO", "ZERO LAST", 0);
    expectLastHeight(html, "ZERO LAST", 0);
    expectHeight(html, "MISSING", "MISSING LAST", null);
    expectLastHeight(html, "MISSING LAST", null);
    expect(nameCell(html, "MISSING")).not.toContain("Heel 0 cm");
  });

  it("preserves distinct decimal heights and the space before cm in both style rows and last headers", () => {
    fixture.rawSkus = [rawSku("DECIMAL-ONE"), rawSku("DECIMAL-TWO")];
    fixture.styleDetails = {
      "DECIMAL-ONE": { last: "DECIMAL LAST ONE", category: "DRESS SHOE" },
      "DECIMAL-TWO": { last: "DECIMAL LAST TWO", category: "DRESS SHOE" },
    };
    fixture.heelData = [
      { lastName: "DECIMAL LAST ONE", heelHeightCm: 8.125 },
      { lastName: "DECIMAL LAST TWO", heelHeightCm: 3.75 },
    ];

    const html = render();
    expectHeight(html, "DECIMAL-ONE", "DECIMAL LAST ONE", 8.125);
    expectHeight(html, "DECIMAL-TWO", "DECIMAL LAST TWO", 3.75);
    expectLastHeight(html, "DECIMAL LAST ONE", 8.125);
    expectLastHeight(html, "DECIMAL LAST TWO", 3.75);
  });

  it("treats null, undefined, NaN, infinities, negative and nonnumeric saved heights as missing", () => {
    const invalid = [
      null,
      undefined,
      NaN,
      Infinity,
      -Infinity,
      -0.5,
      "8.5",
      "",
      false,
    ];
    fixture.rawSkus = invalid.map((_, index) => rawSku(`INVALID-${index}`));
    fixture.styleDetails = Object.fromEntries(
      invalid.map((_, index) => [
        `INVALID-${index}`,
        { last: `INVALID LAST ${index}`, category: "DRESS SHOE" },
      ])
    );
    fixture.heelData = invalid.map((height, index) => ({
      lastName: `INVALID LAST ${index}`,
      heelHeightCm: height,
    }));

    const html = render();
    invalid.forEach((_, index) => {
      expectHeight(html, `INVALID-${index}`, `INVALID LAST ${index}`, null);
      expectLastHeight(html, `INVALID LAST ${index}`, null);
    });
    expect(html).not.toMatch(/Heel (?:NaN|Infinity|-Infinity|-0\.5|0|8\.5) cm/);
  });

  it("matches the exact current last only, never a style name, partial name or split slash alias", () => {
    fixture.rawSkus = [
      rawSku("STYLE-LOOKUP"),
      rawSku("PARTIAL"),
      rawSku("SLASH"),
      rawSku("EXACT-SLASH"),
    ];
    fixture.styleDetails = {
      "STYLE-LOOKUP": { last: "UNRECORDED REAL LAST", category: "DRESS SHOE" },
      PARTIAL: { last: "AYLA LONG", category: "DRESS SHOE" },
      SLASH: { last: "AYLA / NEW", category: "DRESS SHOE" },
      "EXACT-SLASH": { last: "AYLA / OLD", category: "DRESS SHOE" },
    };
    fixture.heelData = [
      { lastName: "STYLE-LOOKUP", heelHeightCm: 12 },
      { lastName: "AYLA", heelHeightCm: 9 },
      { lastName: "AYLA / OLD", heelHeightCm: 4.5 },
    ];

    const html = render();
    for (const style of ["STYLE-LOOKUP", "PARTIAL", "SLASH"]) {
      expectHeight(html, style, fixture.styleDetails[style].last, null);
      expectLastHeight(html, fixture.styleDetails[style].last, null);
    }
    expectHeight(html, "EXACT-SLASH", "AYLA / OLD", 4.5);
    expectLastHeight(html, "AYLA / OLD", 4.5);
    expect(html).not.toContain("Heel 12 cm");
    expect(html).not.toContain("Heel 9 cm");
  });

  it("reflects saved query data arriving, changing and disappearing between actual component renders", () => {
    fixture.rawSkus = [rawSku("REFRESHED")];
    expectHeight(render(), "REFRESHED", "TEST LAST", null);

    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: 8.5 }];
    let html = render();
    expectHeight(html, "REFRESHED", "TEST LAST", 8.5);
    expectLastHeight(html, "TEST LAST", 8.5);

    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: 9.25 }];
    html = render();
    expectHeight(html, "REFRESHED", "TEST LAST", 9.25);
    expectLastHeight(html, "TEST LAST", 9.25);
    expect(html).not.toContain("Heel 8.5 cm");

    fixture.heelData = [];
    html = render();
    expectHeight(html, "REFRESHED", "TEST LAST", null);
    expectLastHeight(html, "TEST LAST", null);
  });

  it("follows a changed current last for the same style and does not retain its previous last height", () => {
    fixture.rawSkus = [rawSku("MOVED")];
    fixture.heelData = [
      { lastName: "FIRST LAST", heelHeightCm: 8.5 },
      { lastName: "SECOND LAST", heelHeightCm: 5.25 },
    ];
    fixture.styleDetails = {
      MOVED: { last: "FIRST LAST", category: "DRESS SHOE" },
    };
    expectHeight(render(), "MOVED", "FIRST LAST", 8.5);

    fixture.styleDetails = {
      MOVED: { last: "SECOND LAST", category: "DRESS SHOE" },
    };
    let html = render();
    expectHeight(html, "MOVED", "SECOND LAST", 5.25);
    expectLastHeight(html, "SECOND LAST", 5.25);
    expectLastHeight(html, "FIRST LAST", null);
    expect(html).not.toContain("Heel 8.5 cm");

    fixture.styleDetails = {
      MOVED: { last: "THIRD LAST", category: "DRESS SHOE" },
    };
    html = render();
    expectHeight(html, "MOVED", "THIRD LAST", null);
    expectLastHeight(html, "SECOND LAST", null);
    expectLastHeight(html, "THIRD LAST", null);
  });

  it("keeps CORE and saved SIZE 11 badges beside the name with heel information below both", () => {
    fixture.rawSkus = [
      { ...rawSku("BADGES", "BLACK", false), is_core: true },
      rawSku("BADGES", "DOVE"),
    ];
    fixture.skuMeta = fixture.rawSkus.map(sku => ({ ...sku, isSize11: true }));
    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: 8.5 }];

    const html = render();
    expectHeight(html, "BADGES", "TEST LAST", 8.5);
    const cell = nameCell(html, "BADGES");
    expect(cell).toMatch(/data-core-style="BADGES"[^>]*>CORE<\/span>/);
    expect(cell).toMatch(/data-size11-style="BADGES"[^>]*>SIZE 11<\/span>/);
    for (const badge of ["data-core-style", "data-size11-style"]) {
      expect(cell.indexOf('data-heel-height-style="BADGES"')).toBeGreaterThan(
        cell.indexOf(`${badge}="BADGES"`)
      );
    }
    expectLastHeight(html, "TEST LAST", 8.5);
  });

  it("keeps the style height visible when the real colourway row expands", () => {
    fixture.rawSkus = [
      rawSku("EXPANDED", "BLACK"),
      rawSku("EXPANDED", "DOVE", false),
    ];
    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: 8.5 }];
    const collapsed = render();
    expect(collapsed).not.toContain("Add colour");
    fixture.expandedStyle = "EXPANDED";

    const html = render();
    expect(html).toContain("Add colour");
    expect(html).toContain(">BLACK</span>");
    expect(html).toContain(">DOVE</span>");
    expectHeight(html, "EXPANDED", "TEST LAST", 8.5);
    expectLastHeight(html, "TEST LAST", 8.5);
    const heelSpan = (source: string) =>
      nameCell(source, "EXPANDED").match(
        /<span\b[^>]*data-heel-height-style="EXPANDED"[^>]*>[\s\S]*?<\/span>/
      )?.[0];
    expect(heelSpan(html)).toBe(heelSpan(collapsed));
  });

  it("excludes cancelled styles and their heel indicators without hiding active same-last siblings", () => {
    fixture.rawSkus = [
      rawSku("LIVE"),
      rawSku("CANCELLED-SIBLING"),
      rawSku("CANCELLED-ONLY"),
    ];
    fixture.styleDetails = {
      "CANCELLED-ONLY": { last: "CANCELLED LAST", category: "DRESS SHOE" },
    };
    fixture.cancelledSet = new Set(["CANCELLED-SIBLING", "CANCELLED-ONLY"]);
    fixture.heelData = [
      { lastName: "TEST LAST", heelHeightCm: 8.5 },
      { lastName: "CANCELLED LAST", heelHeightCm: 10 },
    ];

    const html = render();
    expectHeight(html, "LIVE", "TEST LAST", 8.5);
    expectLastHeight(html, "TEST LAST", 8.5);
    for (const style of fixture.cancelledSet) expectNoStyle(html, style);
    expectLastHeight(html, "CANCELLED LAST", null);
    expect(html).not.toContain("Heel 10 cm");
  });

  it("preserves bought/unbought and Has New SKUs colourway filters while showing the full style's saved height", () => {
    const newer = rawSku("FILTERED-MIXED", "NEW-COLOUR");
    const older = rawSku("FILTERED-MIXED", "OLD-COLOUR", false);
    fixture.rawSkus = [newer, older];
    fixture.expandedStyle = "FILTERED-MIXED";
    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: 8.5 }];
    fixture.skuMeta = fixture.rawSkus.map(sku => ({ ...sku, isSize11: true }));
    const fullRow = styleRow(render(), "FILTERED-MIXED");

    for (const filter of ["bought", "unbought"]) {
      for (const newness of ["All", "Has New SKUs"]) {
        fixture.filter = filter;
        fixture.newness = newness;
        const bought = filter === "bought" ? newer : older;
        fixture.quantities = {
          [getSkuCompositeIdentity(
            bought.style,
            bought.colour,
            bought.leather
          )]: { totalAu: 4 },
        };
        const html = render();
        expect(html).toContain("Add colour");
        expect(html).toContain(">NEW-COLOUR</span>");
        expect(html).not.toContain(">OLD-COLOUR</span>");
        expectHeight(html, "FILTERED-MIXED", "TEST LAST", 8.5);
        expect(nameCell(html, "FILTERED-MIXED")).toContain(
          'data-size11-style="FILTERED-MIXED"'
        );
        // Filtered colourways do not alter the full-range SKU count columns.
        const countCells = (row: string) =>
          row.match(/<td\b[^>]*>[\s\S]*?<\/td>/g)?.slice(2, 5);
        expect(countCells(styleRow(html, "FILTERED-MIXED"))).toEqual(
          countCells(fullRow)
        );
      }
    }
    expect(
      fixture.endpointCalls
        .filter(call => call.name === "buy.getAllSessionQtys")
        .every(
          call =>
            JSON.stringify(call.input) === JSON.stringify({ season: "W27" })
        )
    ).toBe(true);
  });

  it("does not gate saved heel heights on newness or core status and preserves each existing newness filter", () => {
    fixture.rawSkus = [
      rawSku("NEW-ONLY"),
      rawSku("CARRYOVER", "BLACK", false),
      { ...rawSku("CORE-ONLY", "BLACK", false), is_core: true },
      rawSku("MIXED", "NEW-COLOUR"),
      rawSku("MIXED", "OLD-COLOUR", false),
    ];
    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: 8.5 }];
    const allStyles = ["NEW-ONLY", "CARRYOVER", "CORE-ONLY", "MIXED"];
    const scenarios = [
      { newness: "All", visible: allStyles },
      { newness: "Has New SKUs", visible: ["NEW-ONLY", "MIXED"] },
      { newness: "All New", visible: ["NEW-ONLY"] },
      { newness: "No New SKUs", visible: ["CARRYOVER", "CORE-ONLY"] },
    ];
    for (const { newness, visible } of scenarios) {
      fixture.newness = newness;
      const html = render();
      for (const style of allStyles) {
        if (visible.includes(style))
          expectHeight(html, style, "TEST LAST", 8.5);
        else expectNoStyle(html, style);
      }
      expectLastHeight(html, "TEST LAST", 8.5);
    }
  });

  it("requests fresh authoritative heel heights on mount and focus without invoking mutations or invalidations during render", () => {
    fixture.rawSkus = [rawSku("READ-ONLY")];
    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: 8.5 }];
    expectHeight(render(), "READ-ONLY", "TEST LAST", 8.5);
    fixture.expandedStyle = "READ-ONLY";
    fixture.heelData = [{ lastName: "TEST LAST", heelHeightCm: null }];
    expectHeight(render(), "READ-ONLY", "TEST LAST", null);

    expect(
      fixture.endpointCalls.filter(call => call.name === "heelHeight.getAll")
    ).toEqual(
      Array.from({ length: 2 }, () => ({
        name: "heelHeight.getAll",
        input: undefined,
        options: {
          staleTime: 0,
          refetchOnMount: "always",
          refetchOnWindowFocus: "always",
        },
      }))
    );
    expect(fixture.mutationCalls).toEqual([]);
    expect(fixture.invalidationCalls).toEqual([]);
  });
});
