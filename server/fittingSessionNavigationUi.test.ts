import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  expanded: true,
  stateCalls: 0,
  refs: [] as Array<{ current: unknown }>,
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => [
      fixture.stateCalls++ === 0 ? fixture.expanded : initial,
      vi.fn(),
    ],
    useEffect: vi.fn(),
    useRef: (initial: unknown) => {
      const ref = { current: initial };
      fixture.refs.push(ref);
      return ref;
    },
  };
});
vi.mock("@/contexts/SeasonContext", () => ({
  useSeason: () => ({ season: "W27" }),
}));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));
import {
  SessionCard,
  StyleFitRow,
} from "../client/src/components/dashboard/FittingTab";

type Props = React.ComponentProps<typeof StyleFitRow>;
type Element = React.ReactElement<Record<string, any>>;
const session = (
  id: number,
  sessionDate = "2026-12-08"
): Props["sessions"][number] => ({
  id,
  style: "BILLIE",
  fitModel: "KIARA",
  sessionDate,
  notes: `Saved notes ${id}`,
  sampleDate: "2026-12-07",
  sampleType: "Fitting Sample",
  sampleSize: "7",
  images: [],
});
function props(overrides: Partial<Props> = {}): Props {
  return {
    entry: {
      style: "BILLIE",
      last: "BILLIE",
      category: "DRESS SHOE",
      hasNew: true,
      isAllNew: true,
      newSKUs: 1,
      totalSKUs: 1,
    },
    styleMeta: {},
    sessions: [session(1), session(2)],
    knownModels: ["KIARA"],
    imageOverrides: {},
    onFitUpdate: fixture.update,
    onSizeRecommendationUpdate: fixture.update,
    onCreateSession: fixture.create,
    onUploadImage: fixture.update,
    onDeleteImage: fixture.remove,
    onUpdateSession: fixture.update,
    onDeleteSession: fixture.remove,
    onApprove: fixture.update,
    onUndoApproval: fixture.update,
    ...overrides,
  };
}
function walk(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(walk);
  if (!React.isValidElement(value)) return [];
  const node = value as Element;
  return [node, ...walk(node.props.children)];
}
function renderTree(overrides: Partial<Props> = {}) {
  fixture.stateCalls = 0;
  return walk(StyleFitRow(props(overrides)));
}
const controls = (nodes: Element[]) =>
  nodes.filter(node => node.props["aria-label"] === "New session for BILLIE");
const shortcut = (nodes: Element[]) =>
  nodes.find(
    node =>
      node.props["aria-label"] === "Skip to bottom of BILLIE fitting sessions"
  )!;

beforeAll(() => vi.stubGlobal("React", React));
beforeEach(() => {
  fixture.expanded = true;
  fixture.stateCalls = 0;
  fixture.refs = [];
  vi.clearAllMocks();
});

describe("actual style fitting session navigation", () => {
  it("preserves the top New Session action and adds its duplicate after all session cards", () => {
    const nodes = renderTree();
    const buttons = controls(nodes);
    const cards = nodes.filter(node => node.type === SessionCard);
    expect(buttons).toHaveLength(2);
    expect(cards).toHaveLength(2);
    expect(nodes.indexOf(buttons[0])).toBeLessThan(nodes.indexOf(cards[0]));
    expect(nodes.indexOf(buttons[1])).toBeGreaterThan(nodes.indexOf(cards[1]));
    expect(buttons[0].props.type).toBe("button");
    expect(buttons[1].props.type).toBe("button");
    expect(fixture.create).not.toHaveBeenCalled();
  });
  it("routes either New Session action through the unchanged style-specific creation callback", () => {
    const buttons = controls(renderTree());
    buttons[0].props.onClick();
    buttons[1].props.onClick();
    expect(fixture.create.mock.calls).toEqual([["BILLIE"], ["BILLIE"]]);
    expect(fixture.update).not.toHaveBeenCalled();
    expect(fixture.remove).not.toHaveBeenCalled();
  });
  it("scrolls and transfers keyboard focus to this style's footer without creating or editing anything", () => {
    const nodes = renderTree();
    const footer = controls(nodes)[1];
    const target = { scrollIntoView: vi.fn(), focus: vi.fn() };
    footer.props.ref.current = target;
    shortcut(nodes).props.onClick();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(target.scrollIntoView).toHaveBeenCalledWith({
      behavior: "auto",
      block: "end",
    });
    expect(target.focus).toHaveBeenCalledOnce();
    expect(target.focus).toHaveBeenCalledWith({
      preventScroll: true,
    });
    expect(fixture.create).not.toHaveBeenCalled();
    expect(fixture.update).not.toHaveBeenCalled();
    expect(fixture.remove).not.toHaveBeenCalled();
  });
  it("does nothing safely if the footer was unmounted before a shortcut click", () => {
    const nodes = renderTree();
    expect(() => shortcut(nodes).props.onClick()).not.toThrow();
    expect(fixture.create).not.toHaveBeenCalled();
  });
  it("keeps independently expanded styles' shortcut targets separate", () => {
    const first = renderTree();
    const second = renderTree({ entry: { ...props().entry, style: "CUBA" } });
    const firstTarget = { scrollIntoView: vi.fn(), focus: vi.fn() };
    const secondTarget = { scrollIntoView: vi.fn(), focus: vi.fn() };
    controls(first)[1].props.ref.current = firstTarget;
    second.filter(
      node => node.props["aria-label"] === "New session for CUBA"
    )[1].props.ref.current = secondTarget;
    shortcut(first).props.onClick();
    expect(firstTarget.scrollIntoView).toHaveBeenCalledOnce();
    expect(secondTarget.scrollIntoView).not.toHaveBeenCalled();
    second
      .find(
        node =>
          node.props["aria-label"] === "Skip to bottom of CUBA fitting sessions"
      )!
      .props.onClick();
    expect(secondTarget.scrollIntoView).toHaveBeenCalledOnce();
  });
  it.each([0, 1, 30])(
    "keeps both New Session controls available for %i existing sessions",
    count => {
      const nodes = renderTree({
        sessions: Array.from({ length: count }, (_, index) =>
          session(index + 1)
        ),
      });
      expect(controls(nodes)).toHaveLength(2);
      expect(shortcut(nodes)).toBeDefined();
      expect(nodes.filter(node => node.type === SessionCard)).toHaveLength(
        count
      );
    }
  );
  it("keeps all new controls inside the expansion and leaves a collapsed style unchanged", () => {
    fixture.expanded = false;
    const nodes = renderTree();
    expect(controls(nodes)).toHaveLength(0);
    expect(shortcut(nodes)).toBeUndefined();
    expect(nodes.filter(node => node.type === SessionCard)).toHaveLength(0);
  });
  it("preserves chronological order, exact saved content, and the newly-created card edit flag", () => {
    const source = [
      session(8, "2026-12-08"),
      session(3, "2026-12-01"),
      session(2, "2026-12-01"),
    ];
    const before = structuredClone(source);
    const nodes = renderTree({ sessions: source, newlyCreatedSessionId: 8 });
    const cards = nodes.filter(node => node.type === SessionCard);
    expect(cards.map(card => card.props.session.id)).toEqual([2, 3, 8]);
    expect(cards.map(card => card.props.startInEditMode)).toEqual([
      false,
      false,
      true,
    ]);
    expect(source).toEqual(before);
  });
  it("renders readable and accessible controls without changing existing notes or approval actions", () => {
    const html = renderToStaticMarkup(
      React.createElement(StyleFitRow, props())
    );
    expect(html).toContain(
      'aria-label="Skip to bottom of BILLIE fitting sessions"'
    );
    expect(html.match(/aria-label="New session for BILLIE"/g)).toHaveLength(2);
    expect(html).toContain("Saved notes 1");
    expect(html).toContain("Saved notes 2");
    expect(html).toContain("Approve Fit");
    expect(fixture.create).not.toHaveBeenCalled();
    expect(fixture.update).not.toHaveBeenCalled();
  });
});
