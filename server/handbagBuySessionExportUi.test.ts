import React from "react";
import * as XLSX from "xlsx-js-style";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Element = React.ReactElement<Record<string, any>>;
const fixture = vi.hoisted(() => ({
  cached: {} as Record<string, any[]>,
  fresh: {} as Record<string, any[]>,
  fail: "",
  missing: "",
  pending: 0,
  gate: null as Promise<void> | null,
  fetch: vi.fn(),
  writeFile: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => [
      initial === 0 ? fixture.pending : initial,
      vi.fn(),
    ],
    useMemo: (factory: () => unknown) => factory(),
    useRef: (initial: unknown) => ({ current: initial }),
  };
});
vi.mock("@/lib/trpc", () => ({
  trpc: {
    handbag: Object.fromEntries(
      ["listSessions", "listBuyItems", "listStyles"].map(path => [
        path,
        {
          useQuery: () => ({
            data: fixture.cached[path],
            isLoading: false,
            isError: false,
            refetch: async (options: unknown) => {
              fixture.fetch(path, options);
              if (fixture.gate) await fixture.gate;
              if (fixture.fail === path)
                throw new Error(`Latest ${path} unavailable`);
              return {
                data:
                  fixture.missing === path ? undefined : fixture.fresh[path],
                isError: false,
              };
            },
          }),
        },
      ])
    ),
  },
}));
vi.mock("xlsx-js-style", async original => {
  const module = await original<
    typeof import("xlsx-js-style") & {
      default?: typeof import("xlsx-js-style");
    }
  >();
  return { ...module, ...(module.default ?? {}), writeFile: fixture.writeFile };
});
vi.mock("sonner", () => ({
  toast: { success: fixture.success, error: fixture.error },
}));
import HandbagBuySessionsPanel from "@/components/dashboard/HandbagBuySessionsPanel";

function elements(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(elements);
  if (!React.isValidElement(value)) return [];
  const node = value as Element;
  return [node, ...elements(node.props.children)];
}
function button(session = "Current buy") {
  const nodes = elements(HandbagBuySessionsPanel());
  const result = nodes.find(
    node =>
      node.type === "button" &&
      node.props["aria-label"] === `Export handbag buy sheet for ${session}`
  );
  if (!result) throw new Error("Export control missing");
  return result;
}
function exportedRows(): any[][] {
  const wb = fixture.writeFile.mock.calls[0][0];
  return XLSX.utils.sheet_to_json(wb.Sheets["Buy Sheet"], {
    header: 1,
    defval: "",
  }) as any[][];
}
beforeAll(() => vi.stubGlobal("React", React));
beforeEach(() => {
  vi.clearAllMocks();
  fixture.fail = "";
  fixture.missing = "";
  fixture.pending = 0;
  fixture.gate = null;
  fixture.cached = {
    listSessions: [
      { id: 1, name: "Previous buy", createdAt: "2026-07-02" },
      { id: 2, name: "Current buy", createdAt: "2026-12-04" },
    ],
    listBuyItems: [
      {
        id: 1,
        sessionId: 2,
        style: "ARIA",
        colour: "BLACK",
        auQty: 1,
        usaQty: 0,
        nycQty: 0,
      },
    ],
    listStyles: [
      { style: "ARIA", colour: "BLACK", material: "SUEDE", status: "active" },
    ],
  };
  fixture.fresh = {
    listSessions: structuredClone(fixture.cached.listSessions),
    listBuyItems: [
      {
        id: 1,
        sessionId: 2,
        style: "ARIA",
        colour: "BLACK",
        auQty: 60,
        usaQty: 20,
        nycQty: 0,
      },
      {
        id: 2,
        sessionId: 1,
        style: "ARIA",
        colour: "BLACK",
        auQty: 700,
        usaQty: 0,
        nycQty: 0,
      },
    ],
    listStyles: structuredClone(fixture.cached.listStyles),
  };
});

describe("actual handbag Buy Sessions export handlers", () => {
  it("exports only the clicked session using current market values, never cached/all-session totals", async () => {
    button().props.onClick();
    await vi.waitFor(() => expect(fixture.writeFile).toHaveBeenCalledTimes(1));
    expect(fixture.fetch.mock.calls.map(call => call[0]).sort()).toEqual([
      "listBuyItems",
      "listSessions",
      "listStyles",
    ]);
    for (const [, options] of fixture.fetch.mock.calls)
      expect(options).toEqual({ throwOnError: true });
    const rows = exportedRows();
    expect(rows[3]).toEqual(["HANDBAGS", "ARIA", "BLACK SUEDE", 60, 20, 80]);
    expect(rows.at(-1)).toEqual(["TOTAL", "", "", 60, 20, 80]);
    expect(fixture.writeFile.mock.calls[0][1]).toBe(
      "HANDBAGS_Current buy_BUY.xlsx"
    );
    expect(fixture.writeFile.mock.calls[0][2]).toEqual({
      bookType: "xlsx",
      cellStyles: true,
    });
    expect(fixture.success).toHaveBeenCalled();
  });
  it("uses a freshly renamed session in the workbook and filename", async () => {
    fixture.fresh.listSessions[1].name = "Renamed buy";
    button().props.onClick();
    await vi.waitFor(() => expect(fixture.writeFile).toHaveBeenCalledOnce());
    expect(fixture.writeFile.mock.calls[0][1]).toBe(
      "HANDBAGS_Renamed buy_BUY.xlsx"
    );
    expect(exportedRows()[0][0]).toContain("Renamed buy");
  });
  it.each(["listSessions", "listBuyItems", "listStyles"])(
    "stops the download if fresh %s fails",
    async path => {
      fixture.fail = path;
      button().props.onClick();
      await vi.waitFor(() => expect(fixture.error).toHaveBeenCalled());
      expect(fixture.writeFile).not.toHaveBeenCalled();
      expect(fixture.success).not.toHaveBeenCalled();
    }
  );
  it.each(["listSessions", "listBuyItems", "listStyles"])(
    "does not substitute stale data if fresh %s is undefined",
    async path => {
      fixture.missing = path;
      button().props.onClick();
      await vi.waitFor(() => expect(fixture.error).toHaveBeenCalled());
      expect(fixture.writeFile).not.toHaveBeenCalled();
    }
  );
  it("prevents a removed session from exporting under its old name", async () => {
    fixture.fresh.listSessions = fixture.fresh.listSessions.filter(
      row => row.id !== 2
    );
    button().props.onClick();
    await vi.waitFor(() => expect(fixture.error).toHaveBeenCalled());
    expect(fixture.writeFile).not.toHaveBeenCalled();
  });
  it("excludes a just-cancelled colourway even when its cached status remains active", async () => {
    fixture.fresh.listStyles[0].status = "cancelled";
    button().props.onClick();
    await vi.waitFor(() => expect(fixture.error).toHaveBeenCalled());
    expect(fixture.writeFile).not.toHaveBeenCalled();
  });
  it("waits for fresh reads and blocks double-click and sibling-session downloads until they finish", async () => {
    let release!: () => void;
    fixture.gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const nodes = elements(HandbagBuySessionsPanel());
    const buttons = nodes.filter(
      node =>
        node.type === "button" &&
        node.props["aria-label"]?.startsWith("Export handbag")
    );
    const current = buttons.find(node =>
      node.props["aria-label"].endsWith("Current buy")
    )!;
    current.props.onClick();
    current.props.onClick();
    buttons.find(node => node !== current)!.props.onClick();
    expect(fixture.fetch).toHaveBeenCalledTimes(3);
    expect(fixture.writeFile).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(fixture.writeFile).toHaveBeenCalledOnce());
    expect(exportedRows()[3].at(-1)).toBe(80);
  });
  it("allows retrying a failed export from the same control", async () => {
    fixture.fail = "listStyles";
    const control = button();
    control.props.onClick();
    await vi.waitFor(() => expect(fixture.error).toHaveBeenCalled());
    fixture.fail = "";
    control.props.onClick();
    await vi.waitFor(() => expect(fixture.writeFile).toHaveBeenCalledOnce());
  });
  it("does not download an empty session", async () => {
    fixture.fresh.listBuyItems = [];
    button().props.onClick();
    await vi.waitFor(() => expect(fixture.error).toHaveBeenCalled());
    expect(fixture.writeFile).not.toHaveBeenCalled();
  });
  it("disables every session export and shows busy text while an export is in flight", () => {
    fixture.pending = 2;
    const current = button();
    expect(current.props.disabled).toBe(true);
    expect(current.props["aria-busy"]).toBe(true);
    expect(current.props.children).toContain("Exporting…");
    expect(button("Previous buy").props.disabled).toBe(true);
  });
});
