import React from "react";
import * as XLSX from "xlsx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type RawSku = {
  style: string;
  colour: string;
  leather: string;
  colour2?: string | null;
  leather2?: string | null;
  is_new: boolean;
  _sourceColour?: string;
  _sourceLeather?: string;
};
type SavedSku = Omit<RawSku, "is_new"> & {
  isSize11?: boolean | null;
  sampleStatus?: string | null;
};
type SavedParent = {
  id: number;
  style: string;
  lastName: string;
  category: string;
  season: string;
  isSize11?: boolean | null;
};
type ExportRow = Record<string, string | number>;
type Element = React.ReactElement<Record<string, any>>;

const fixture = vi.hoisted(() => ({
  season: "W27",
  rawSkus: [] as RawSku[],
  cachedSku: [] as SavedSku[],
  freshSku: [] as SavedSku[],
  cachedParents: [] as SavedParent[],
  freshParents: [] as SavedParent[],
  cancelledSkus: [] as Array<{
    style: string;
    colour: string;
    leather: string;
  }>,
  cancelledStyles: [] as Array<{ style: string }>,
  styles: [] as Array<{ style: string; last: string; category: string }>,
  styleMeta: [] as Array<Record<string, unknown>>,
  heelHeights: [] as Array<{ lastName: string; heelHeightCm: number }>,
  failFetch: null as string | null,
  events: [] as string[],
  fetch: vi.fn(),
  mutate: vi.fn(),
  writeFile: vi.fn(),
  jsonToSheet: vi.fn(),
  attachment: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

// Invoke the real component and walk its returned elements, without mounting a
// DOM or executing children. Only hooks/IO are replaced; no export logic is copied.
vi.mock("react", async importOriginal => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: any) => [
      typeof initial === "function" ? initial() : initial,
      vi.fn(),
    ],
    useMemo: (factory: () => unknown) => factory(),
    useCallback: (callback: unknown) => callback,
  };
});
vi.mock("@/contexts/SeasonContext", () => ({
  useSeason: () => ({ season: fixture.season }),
}));
vi.mock("@/hooks/useCustomSkus", () => ({
  useCustomSkus: () => ({
    mergedRawSkus: fixture.rawSkus,
    mergedStyles: fixture.styles.length
      ? fixture.styles
      : Array.from(new Set(fixture.rawSkus.map(sku => sku.style))).map(
          style => ({
            style,
            last: "TEST LAST",
            category: "DRESS SHOE",
          })
        ),
    customStyleRows: fixture.cachedParents,
    customSkus: [],
  }),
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
              mutate: fixture.mutate,
              mutateAsync: fixture.mutate,
              isPending: false,
            });
          if (key === "fetch")
            return (input?: unknown) => fixture.fetch(path.join("."), input);
          if (key === "invalidate") return vi.fn();
          if (key === "useQuery")
            return () => {
              const name = path.join(".");
              const data: Record<string, unknown> = {
                "sku.getAll": fixture.cachedSku,
                "customStyle.getAll": fixture.cachedParents,
                "style.getAll": fixture.styleMeta,
                "cancelledSku.list": fixture.cancelledSkus,
                "styles.listCancelled": fixture.cancelledStyles,
                "heelHeight.getAll": fixture.heelHeights,
                "ap21SizeRange.getAll": {},
                "ap21Refs.getAllStyleRefs": {},
                "ap21Refs.getAllColourRefs": {},
                "ap21Export.getExported": {},
              };
              return {
                data: data[name] ?? [],
                isLoading: false,
                refetch: vi.fn(),
              };
            };
          return endpoint([...path, key]);
        },
      }
    );
  return { trpc: endpoint() };
});
vi.mock("xlsx", async importOriginal => {
  const actual = await importOriginal<typeof import("xlsx")>();
  return {
    ...actual,
    writeFile: fixture.writeFile,
    utils: {
      ...actual.utils,
      json_to_sheet: (rows: any[], options?: XLSX.JSON2SheetOpts) => {
        fixture.events.push("workbook");
        fixture.jsonToSheet(rows);
        return actual.utils.json_to_sheet(rows, options);
      },
    },
  };
});
vi.mock("sonner", () => ({
  toast: { error: fixture.toastError, success: fixture.toastSuccess },
}));
vi.mock("@/components/dashboard/PptxSyncModal", () => ({
  default: () => null,
}));
vi.mock("@/components/dashboard/AP21ColourCodeModal", () => ({
  default: () => null,
}));
vi.mock("@/components/dashboard/EmailExportDialog", () => ({
  EmailExportDialog: () => null,
}));
vi.mock("@/lib/exportEmailAttachment", () => ({
  workbookToEmailAttachment: async (
    workbook: XLSX.WorkBook,
    filename: string
  ) => {
    fixture.attachment(workbook, filename);
    // In-memory encoding only: no FileReader, filesystem download, or real email.
    return {
      filename,
      base64: XLSX.write(workbook, { bookType: "xlsx", type: "base64" }),
    };
  },
  csvToEmailAttachment: vi.fn(),
}));

import ExportPanel from "@/components/dashboard/ExportPanel";

const COLUMNS = [
  "Last",
  "Style",
  "Category",
  "Heel Height (cm)",
  "Colour / Leather",
  "Status",
  "Size 11",
  "Sample Status",
  "Fit Rating",
  "Fitting Notes",
];
const CHANNELS = ["download", "email"] as const;
type Channel = (typeof CHANNELS)[number];

function sku(style: string, colour: string, isNew = true): RawSku {
  return { style, colour, leather: "NAPPA", is_new: isNew };
}
function meta(
  raw: RawSku,
  isSize11: boolean | null,
  sampleStatus = "waiting"
): SavedSku {
  return {
    style: raw.style,
    colour: raw._sourceColour ?? raw.colour,
    leather: raw._sourceLeather ?? raw.leather,
    colour2: raw.colour2,
    leather2: raw.leather2,
    isSize11,
    sampleStatus,
  };
}
function parent(
  style: string,
  isSize11: boolean | null,
  season = fixture.season
): SavedParent {
  return {
    id: 1,
    style,
    lastName: "TEST LAST",
    category: "DRESS SHOE",
    season,
    isSize11,
  };
}
function walk(node: React.ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!React.isValidElement<Record<string, any>>(node)) return [];
  return [node, ...walk(node.props.children)];
}
function text(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return React.isValidElement<Record<string, any>>(node)
    ? text(node.props.children)
    : "";
}
function handlers() {
  vi.stubGlobal("React", React); // Vitest's TSX transform uses the classic runtime.
  const elements = walk(ExportPanel({ onClose: vi.fn() }));
  const download = elements.find(
    element =>
      element.type === "button" &&
      text(element.props.children) === "Download Excel"
  );
  const email = elements.find(
    element => element.props.exportType === "Full Data Export"
  );
  expect(download, "real Download Excel button").toBeDefined();
  expect(email, "real Full Data Export EmailExportDialog").toBeDefined();
  return {
    download: download!.props.onClick as () => unknown,
    email: email!.props.buildAttachment as () => Promise<{
      filename: string;
      base64: string;
    }>,
  };
}
function workbookRows(workbook: XLSX.WorkBook): ExportRow[] {
  expect(workbook.SheetNames).toEqual(["Full SKU Data"]);
  return XLSX.utils.sheet_to_json(workbook.Sheets["Full SKU Data"], {
    defval: "",
  });
}
async function runExport(
  channel: Channel,
  actual = handlers()
): Promise<ExportRow[]> {
  if (channel === "email") {
    const attachment = await actual.email();
    expect(attachment.filename).toBe("Winter_27_Full_Export.xlsx");
    expect(fixture.writeFile).not.toHaveBeenCalled();
    return workbookRows(XLSX.read(attachment.base64, { type: "base64" }));
  }
  await actual.download();
  expect(fixture.writeFile).toHaveBeenCalledTimes(1);
  const [workbook, filename] = fixture.writeFile.mock.calls[0];
  expect(filename).toBe("Winter_27_Full_Export.xlsx");
  return workbookRows(workbook);
}
function expectFlags(
  rows: ExportRow[],
  expected: "Yes" | "No",
  count = fixture.rawSkus.length
) {
  expect(rows).toHaveLength(count);
  expect(rows.map(row => row["Size 11"])).toEqual(Array(count).fill(expected));
}
function expectFreshRequests(times = 1) {
  expect(
    fixture.fetch.mock.calls.filter(([path]) => path === "sku.getAll")
  ).toEqual(Array.from({ length: times }, () => ["sku.getAll", undefined]));
  expect(
    fixture.fetch.mock.calls.filter(([path]) => path === "customStyle.getAll")
  ).toEqual(
    Array.from({ length: times }, () => [
      "customStyle.getAll",
      { season: fixture.season },
    ])
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(fixture, {
    season: "W27",
    rawSkus: [],
    cachedSku: [],
    freshSku: [],
    cachedParents: [],
    freshParents: [],
    cancelledSkus: [],
    cancelledStyles: [],
    styles: [],
    styleMeta: [],
    heelHeights: [],
    failFetch: null,
    events: [],
  });
  fixture.fetch.mockImplementation(
    async (path: string, input?: { season?: string }) => {
      fixture.events.push(path);
      if (path === fixture.failFetch) throw new Error(`${path} unavailable`);
      if (path === "sku.getAll") return fixture.freshSku;
      if (path === "customStyle.getAll")
        return fixture.freshParents.filter(row => row.season === input?.season);
      throw new Error(`Unexpected fetch: ${path}`);
    }
  );
});
afterEach(() => {
  expect(
    fixture.mutate,
    "full export must never mark AP21, write DB data, or send email"
  ).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(CHANNELS)("Full Export Size 11: actual %s handler", channel => {
  it("exports all ten ALLY colourways as Yes from fresh metadata, not cached false flags", async () => {
    fixture.rawSkus = Array.from({ length: 10 }, (_, index) =>
      sku("ALLY", `COLOUR ${index + 1}`, index % 2 === 0)
    );
    fixture.cachedSku = fixture.rawSkus.map(raw => meta(raw, false));
    const actual = handlers();
    // Persisted values become available after the panel rendered.
    fixture.freshSku = fixture.rawSkus.map(raw => meta(raw, true));
    expectFlags(await runExport(channel, actual), "Yes", 10);
    expectFreshRequests();
    expect(fixture.events.slice(0, 2).sort()).toEqual([
      "customStyle.getAll",
      "sku.getAll",
    ]);
    expect(fixture.events[2]).toBe("workbook");
  });

  it.each([true, false])(
    "honours a fresh current-season parent %s over contradictory children and cached parent",
    async flag => {
      fixture.rawSkus = [sku("PARENT", "BLACK"), sku("PARENT", "DOVE", false)];
      fixture.freshSku = fixture.rawSkus.map(raw => meta(raw, !flag));
      fixture.cachedParents = [parent("PARENT", !flag)];
      fixture.freshParents = [
        parent("PARENT", !flag, "S26"),
        parent("PARENT", flag),
      ];
      expectFlags(await runExport(channel), flag ? "Yes" : "No");
      expectFreshRequests();
    }
  );

  it.each(["false", "missing", "null"] as const)(
    "marks every row No when a null parent has one %s child",
    async state => {
      fixture.rawSkus = [sku("MIXED", "BLACK"), sku("MIXED", "DOVE", false)];
      fixture.freshSku = [meta(fixture.rawSkus[0], true)];
      if (state !== "missing")
        fixture.freshSku.push(
          meta(fixture.rawSkus[1], state === "false" ? false : null)
        );
      fixture.freshParents = [parent("MIXED", null)];
      expectFlags(await runExport(channel), "No");
    }
  );

  it("falls back to all confirmed children for a null parent, ignoring another season's false parent", async () => {
    fixture.rawSkus = [
      sku("ALL-CONFIRMED", "BLACK"),
      sku("ALL-CONFIRMED", "DOVE"),
    ];
    fixture.freshSku = fixture.rawSkus.map(raw => meta(raw, true));
    fixture.freshParents = [
      parent("ALL-CONFIRMED", false, "S26"),
      parent("ALL-CONFIRMED", null),
    ];
    expectFlags(await runExport(channel), "Yes");
    expectFreshRequests();
  });

  it("uses the full active physical range, including existing, waiting and unbought colourways", async () => {
    fixture.rawSkus = [
      sku("FULL-RANGE", "NEW-RECEIVED"),
      sku("FULL-RANGE", "EXISTING-WAITING", false),
    ];
    fixture.freshSku = [
      meta(fixture.rawSkus[0], true, "received"),
      meta(fixture.rawSkus[1], false),
    ];
    expectFlags(await runExport(channel), "No", 2);
  });

  it.each([true, false])(
    "resolves corrected _sourceColour/_sourceLeather identity (saved %s), not display aliases",
    async flag => {
      const corrected: RawSku = {
        ...sku("ALIAS", "IVORY"),
        leather: "SUEDE",
        _sourceColour: "BLACK",
        _sourceLeather: "NAPPA",
      };
      fixture.rawSkus = [corrected];
      fixture.freshSku = [
        meta(corrected, flag, "received"),
        {
          style: "ALIAS",
          colour: "IVORY",
          leather: "SUEDE",
          isSize11: !flag,
          sampleStatus: "fitting_sample",
        },
      ];
      const rows = await runExport(channel);
      expectFlags(rows, flag ? "Yes" : "No");
      expect(rows[0]["Colour / Leather"]).toBe("IVORY SUEDE");
      expect(rows[0]["Sample Status"]).toBe("Received");
    }
  );

  it.each(["missing", "false", "legacy"] as const)(
    "does not lend a dual-upper sibling's confirmation to a %s Upper 2 identity",
    async state => {
      const royal: RawSku = {
        ...sku("DUAL", "ECRU"),
        leather: "SNAKE",
        colour2: "ROYAL",
        leather2: "SUEDE",
      };
      const lipstick: RawSku = { ...royal, colour2: "LIPSTICK" };
      fixture.rawSkus = [royal, lipstick];
      fixture.freshSku = [meta(royal, true, "received")];
      if (state === "false")
        fixture.freshSku.push(meta(lipstick, false, "fitting_sample"));
      if (state === "legacy")
        fixture.freshSku.push({
          ...meta(royal, true),
          colour2: null,
          leather2: null,
        });
      const rows = await runExport(channel);
      expectFlags(rows, "No");
      const byLabel = Object.fromEntries(
        rows.map(row => [row["Colour / Leather"], row])
      );
      expect(byLabel["ECRU SNAKE/ROYAL SUEDE"]["Sample Status"]).toBe(
        "Received"
      );
      expect(byLabel["ECRU SNAKE/LIPSTICK SUEDE"]["Sample Status"]).toBe(
        state === "false" ? "Fitting Sample" : "Waiting"
      );
    }
  );

  it("allows distinct confirmed Upper 2 physical identities without losing their ordered labels", async () => {
    const royal: RawSku = {
      ...sku("DUAL-YES", "ECRU"),
      leather: "SNAKE",
      colour2: "ROYAL",
      leather2: "SUEDE",
    };
    fixture.rawSkus = [royal, { ...royal, colour2: "LIPSTICK" }];
    fixture.freshSku = fixture.rawSkus.map(raw => meta(raw, true));
    const rows = await runExport(channel);
    expectFlags(rows, "Yes");
    expect(rows.map(row => row["Colour / Leather"])).toEqual([
      "ECRU SNAKE/LIPSTICK SUEDE",
      "ECRU SNAKE/ROYAL SUEDE",
    ]);
  });

  it("excludes cancelled styles/colourways from rows and from the all-active safeguard", async () => {
    const live = sku("LIVE", "BLACK");
    const cancelledColour = sku("LIVE", "DOVE");
    const cancelledStyle = sku("CANCELLED", "BLACK");
    fixture.rawSkus = [live, cancelledColour, cancelledStyle];
    fixture.freshSku = [
      meta(live, true),
      meta(cancelledColour, false),
      meta(cancelledStyle, true),
    ];
    fixture.cancelledSkus = [cancelledColour];
    fixture.cancelledStyles = [{ style: "CANCELLED" }];
    const rows = await runExport(channel);
    expectFlags(rows, "Yes", 1);
    expect(rows[0].Style).toBe("LIVE");
  });

  it.each(["sku.getAll", "customStyle.getAll"])(
    "does not generate a stale workbook when %s fetching fails",
    async failedEndpoint => {
      fixture.rawSkus = [sku("ALLY", "BLACK")];
      fixture.cachedSku = fixture.rawSkus.map(raw => meta(raw, true));
      fixture.failFetch = failedEndpoint;
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const actual = handlers();
      if (channel === "email") {
        await expect(actual.email()).rejects.toThrow(
          `${failedEndpoint} unavailable`
        );
      } else {
        // Download may surface the error through toast or reject; neither may write.
        await Promise.resolve()
          .then(() => actual.download())
          .catch(error => {
            expect(error).toBeInstanceOf(Error);
            expect(error.message).toBe(`${failedEndpoint} unavailable`);
          });
        expect(fixture.toastSuccess).not.toHaveBeenCalled();
      }
      expect(fixture.jsonToSheet).not.toHaveBeenCalled();
      expect(fixture.writeFile).not.toHaveBeenCalled();
      expect(fixture.attachment).not.toHaveBeenCalled();
    }
  );
});

describe("Full Export workbook compatibility", () => {
  it("download and email build the same fresh rows while preserving columns, fields, widths and ordering", async () => {
    fixture.rawSkus = [
      sku("ZETA", "BLACK", false),
      sku("ALLY", "DOVE", false),
      sku("ALLY", "BLACK"),
    ];
    fixture.cachedSku = fixture.rawSkus.map(raw => meta(raw, false));
    fixture.freshSku = [
      meta(fixture.rawSkus[0], true, "fitting_sample"),
      meta(fixture.rawSkus[1], true),
      meta(fixture.rawSkus[2], true, "received"),
    ];
    fixture.styles = [
      { style: "ZETA", last: "ZETA LAST", category: "BOOTS" },
      { style: "ALLY", last: "Ally Last", category: "DRESS SHOE" },
    ];
    fixture.heelHeights = [{ lastName: "ALLY LAST", heelHeightCm: 6.5 }];
    fixture.styleMeta = [
      {
        style: "ALLY",
        fitRating: "runs_small",
        sizeRecommendation: "half_size_up",
        fittingNotes: "Check toe room",
      },
      { style: "ZETA", fitRating: "tts", fittingNotes: "Approved" },
    ];
    const actual = handlers();
    const downloaded = await runExport("download", actual);
    const [downloadBook, downloadFilename] = fixture.writeFile.mock.calls[0];
    const attachment = await actual.email();
    const emailBook = XLSX.read(attachment.base64, { type: "base64" });
    expect(workbookRows(emailBook)).toEqual(downloaded);
    expect(attachment.filename).toBe(downloadFilename);
    expectFreshRequests(2);
    expect(downloaded.map(row => [row.Style, row["Colour / Leather"]])).toEqual(
      [
        ["ALLY", "BLACK NAPPA"],
        ["ALLY", "DOVE NAPPA"],
        ["ZETA", "BLACK NAPPA"],
      ]
    );
    expect(Object.keys(downloaded[0])).toEqual(COLUMNS);
    expect(downloaded).toEqual([
      {
        Last: "Ally Last",
        Style: "ALLY",
        Category: "DRESS SHOE",
        "Heel Height (cm)": 6.5,
        "Colour / Leather": "BLACK NAPPA",
        Status: "New",
        "Size 11": "Yes",
        "Sample Status": "Received",
        "Fit Rating": "Runs Small",
        "Fitting Notes": "Runs Small — Half Size Up — Check toe room",
      },
      {
        Last: "Ally Last",
        Style: "ALLY",
        Category: "DRESS SHOE",
        "Heel Height (cm)": 6.5,
        "Colour / Leather": "DOVE NAPPA",
        Status: "Existing",
        "Size 11": "Yes",
        "Sample Status": "Waiting",
        "Fit Rating": "Runs Small",
        "Fitting Notes": "Runs Small — Half Size Up — Check toe room",
      },
      {
        Last: "ZETA LAST",
        Style: "ZETA",
        Category: "BOOTS",
        "Heel Height (cm)": "",
        "Colour / Leather": "BLACK NAPPA",
        Status: "Existing",
        "Size 11": "Yes",
        "Sample Status": "Fitting Sample",
        "Fit Rating": "True to Size",
        "Fitting Notes": "Approved",
      },
    ]);
    expect(
      XLSX.utils.sheet_to_json(downloadBook.Sheets["Full SKU Data"], {
        header: 1,
      })[0]
    ).toEqual(COLUMNS);
    expect(downloadBook.Sheets["Full SKU Data"]["!cols"]).toEqual(
      [14, 14, 16, 14, 32, 10, 8, 14, 18, 24].map(wch => ({ wch }))
    );
    expect(fixture.writeFile).toHaveBeenCalledTimes(1);
    expect(fixture.attachment).toHaveBeenCalledTimes(1);
  });
});
