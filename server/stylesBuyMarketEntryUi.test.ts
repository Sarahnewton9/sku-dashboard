import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  stateCall: 0,
  selectedId: 7 as number | null,
  locked: false,
  items: [] as any[],
  fallbackItems: [] as any[],
  mutate: vi.fn(),
  refetch: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const index = fixture.stateCall++;
      return [index === 19 ? "MARKETTEST" : index === 20 ? fixture.selectedId : initial, vi.fn()];
    },
    useMemo: (fn: () => unknown) => fn(),
    useCallback: (fn: unknown) => fn,
    useEffect: vi.fn(),
    useRef: (initial: unknown) => ({ current: initial }),
  };
});
vi.mock("@/contexts/SeasonContext", () => ({ useSeason: () => ({ season: "W27" }) }));
vi.mock("@/hooks/useCancelledStyles", () => ({ useCancelledStyles: () => ({ cancelledSet: new Set(), raw: [] }) }));
vi.mock("@/hooks/useStyleCategories", () => ({
  useStyleCategories: () => ({ getCategory: (_: unknown, category: string) => category, getTrendFlag: () => null, getTrends: () => [], allTrends: [] }),
}));
vi.mock("@/hooks/useCustomSkus", () => ({
  useCustomSkus: () => ({
    customStyleRows: [], customSkus: [],
    mergedRawSkus: [{ style: "MARKETTEST", colour: "BLACK", leather: "NAPPA", colour2: "STONE", leather2: "SUEDE", is_new: true }],
    mergedStyles: [{ style: "MARKETTEST", last: "TEST LAST", category: "DRESS SHOE", leathers: ["NAPPA"], colours: ["BLACK"], totalSKUs: 1, newSKUs: 1, existingSKUs: 0, hasNew: true, isAllNew: true }],
    refetch: vi.fn(), refetchImageOverrides: vi.fn(), refetchCustomStyles: vi.fn(),
  }),
}));
vi.mock("@/lib/trpc", () => {
  const endpoint = (path: string[] = []): any => new Proxy({}, { get: (_, key: string) => {
    if (key === "useUtils") return () => endpoint();
    if (key === "useMutation") return () => ({ mutate: path.join(".") === "buy.upsertItem" ? fixture.mutate : vi.fn(), mutateAsync: path.join(".") === "buy.upsertItem" ? fixture.mutate : vi.fn().mockResolvedValue(undefined), isPending: false });
    if (key === "useQuery") return (input?: any) => {
      const name = path.join(".");
      const sessions = [{ id: 7, name: "09.12", isLocked: fixture.locked, createdAt: new Date("2026-12-09") }, { id: 6, name: "04.12", isLocked: true, createdAt: new Date("2026-12-04") }];
      return { data: name === "buy.getSessions" ? sessions : name === "buy.getItems" ? (input.sessionId === 7 ? fixture.items : fixture.fallbackItems) : name === "buy.getAllSessionQtys" ? {} : name === "buy.getActive" ? sessions[0] : [], isLoading: false, isError: false, refetch: fixture.refetch };
    };
    if (key === "invalidate") return fixture.invalidate;
    return endpoint([...path, key]);
  } });
  return { trpc: endpoint() };
});
vi.mock("@/components/dashboard/SkuDetailPanel", () => ({ default: () => null }));
vi.mock("@/components/dashboard/StylePricingCard", () => ({ StylePricingCard: () => null }));
vi.mock("@/components/dashboard/LastMeasurementsPanel", () => ({ LastMeasurementsPanel: () => null }));
vi.mock("@/components/dashboard/CostRequestImportDialog", () => ({ CostRequestImportDialog: () => null }));
vi.mock("@/components/dashboard/BuySessionBar", () => ({ default: () => null }));
vi.mock("@/components/dashboard/EmailExportDialog", () => ({ EmailExportDialog: () => null }));
import StylesTab from "@/components/dashboard/StylesTab";

type Element = React.ReactElement<Record<string, any>>;
function walk(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(walk);
  if (!React.isValidElement(value)) return [];
  const element = value as Element;
  return [element, ...walk(element.props.children)];
}
const row = (values: Record<string, unknown>) => ({ id: 1, sessionId: 7, style: "MARKETTEST", colour: "BLACK", leather: "NAPPA", colour2: "STONE", leather2: "SUEDE", auQty: 0, usaQty: 0, nycQty: 0, laQty: 0, qty: 0, ...values });
function inputs() {
  fixture.stateCall = 0;
  return walk(StylesTab()).filter(node => node.type === "input" && node.props.type === "number" && node.props.onBlur && node.props.onChange);
}
const values = (controls: Element[]) => controls.map(control => Number(control.props.defaultValue || 0));
async function change(control: Element, value: string) {
  control.props.onChange({ target: { value } });
  return control.props.onBlur();
}
beforeEach(() => {
  vi.stubGlobal("React", React);
  Object.assign(fixture, { stateCall: 0, selectedId: 7, locked: false, items: [], fallbackItems: [] });
  vi.clearAllMocks();
  fixture.mutate.mockResolvedValue(undefined);
});

describe("actual By Style market quantity inputs", async () => {
  it.each([
    [{ usaQty: 60, qty: 60 }, [0, 60, 0, 0]],
    [{ nycQty: 18, qty: 18 }, [0, 0, 18, 0]],
    [{ laQty: 12, qty: 12 }, [0, 0, 0, 12]],
    [{ usaQty: 60, nycQty: 18, laQty: 12, qty: 90 }, [0, 60, 18, 12]],
  ])("shows zero AU for a split overseas-only row %j", (stored, expected) => {
    fixture.items = [row(stored)];
    expect(values(inputs())).toEqual(expected);
    expect(fixture.mutate).not.toHaveBeenCalled();
  });
  it("retains genuine AU and supports true unsplit legacy AU records", async () => {
    fixture.items = [row({ auQty: 40, usaQty: 60, qty: 100 })];
    expect(values(inputs())).toEqual([40, 60, 0, 0]);
    fixture.items = [row({ qty: 40 })];
    expect(values(inputs())).toEqual([40, 0, 0, 0]);
  });
  it.each([[1, "60", [0, 60, 0, 0]], [2, "18", [0, 0, 18, 0]], [3, "12", [0, 0, 0, 12]]])(
    "direct typing into market input %i saves only that market on a new SKU", async (index, value, expected) => {
      const controls = inputs();
      expect(controls).toHaveLength(4);
      await change(controls[index as number], value as string);
      const payload = fixture.mutate.mock.calls[0][0];
      expect([payload.auQty, payload.usaQty, payload.nycQty, payload.laQty]).toEqual(expected);
      expect(payload).toMatchObject({ sessionId: 7, style: "MARKETTEST", colour: "BLACK", leather: "NAPPA", colour2: "STONE", leather2: "SUEDE" });
    }
  );
  it("does not feed the legacy total back to AU while saving the next store", async () => {
    fixture.items = [row({ usaQty: 60, qty: 60 })];
    await change(inputs()[2], "18");
    expect(fixture.mutate.mock.calls[0][0]).toMatchObject({ auQty: 0, usaQty: 60, nycQty: 18, laQty: 0 });
  });
  it("preserves genuine AU and every other market during a one-field edit", async () => {
    fixture.items = [row({ auQty: 40, usaQty: 60, nycQty: 18, laQty: 12, qty: 130 })];
    await change(inputs()[3], "15");
    expect(fixture.mutate.mock.calls[0][0]).toMatchObject({ auQty: 40, usaQty: 60, nycQty: 18, laQty: 15 });
  });
  it("clearing AU sends zero without deleting overseas quantities", async () => {
    fixture.items = [row({ auQty: 40, usaQty: 60, nycQty: 18, laQty: 12, qty: 130 })];
    await change(inputs()[0], "");
    expect(fixture.mutate.mock.calls[0][0]).toMatchObject({ auQty: 0, usaQty: 60, nycQty: 18, laQty: 12 });
  });
  it("does not borrow a sibling Upper 2 or a different session's quantities", async () => {
    fixture.items = [row({ colour2: "VINO", leather2: "PATENT", auQty: 300, qty: 300 })];
    fixture.fallbackItems = [row({ auQty: 600, qty: 600 })];
    expect(values(inputs())).toEqual([0, 0, 0, 0]);
    await change(inputs()[1], "24");
    expect(fixture.mutate.mock.calls[0][0]).toMatchObject({ sessionId: 7, colour2: "STONE", leather2: "SUEDE", auQty: 0, usaQty: 24 });
  });
  it.each(["locked", "unselected"])("keeps %s sessions read-only", async state => {
    if (state === "locked") fixture.locked = true;
    else fixture.selectedId = null;
    const controls = inputs();
    expect(controls.every(control => control.props.disabled)).toBe(true);
    await change(controls[1], "24");
    expect(fixture.mutate).not.toHaveBeenCalled();
  });
});
