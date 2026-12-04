import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const panels = vi.hoisted(() => ({ footwear: vi.fn(), handbags: vi.fn() }));
vi.mock("../client/src/components/dashboard/BuySessionsPanel", () => ({
  default: () => { panels.footwear(); return React.createElement("section", { "data-testid": "footwear-sessions" }, "Existing footwear sessions"); },
}));
vi.mock("../client/src/components/dashboard/HandbagBuySessionsPanel", () => ({
  default: () => { panels.handbags(); return React.createElement("section", { "data-testid": "handbag-sessions" }, "Saved handbag sessions"); },
}));
import BuySessionsTab from "../client/src/components/dashboard/BuySessionsTab";

beforeAll(() => { (globalThis as any).React = React; });
beforeEach(() => { vi.clearAllMocks(); });
const render = () => renderToStaticMarkup(React.createElement(BuySessionsTab));

describe("Buy Sessions range toggle", () => {
  it("provides an accessible Footwear / Handbags tab list", () => {
    const html = render();
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Buy session range"');
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toContain("Footwear</button>");
    expect(html).toContain("Handbags</button>");
  });

  it("defaults to the unchanged footwear session workflow", () => {
    const html = render();
    expect(html).toContain('data-testid="footwear-sessions"');
    expect(panels.footwear).toHaveBeenCalledTimes(1);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-selected="true"[^>]*id="[^"]*-trigger-footwear"/);
  });

  it("does not mount or query the inactive handbag view on initial load", () => {
    const html = render();
    expect(panels.handbags).not.toHaveBeenCalled();
    expect(html).not.toContain('data-testid="handbag-sessions"');
  });

  it("links each tab to its own panel instead of combining purchase lists", () => {
    const html = render();
    expect(html).toMatch(/aria-controls="[^"]*-content-footwear"/);
    expect(html).toMatch(/aria-controls="[^"]*-content-handbags"/);
    expect(html.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(html).toMatch(/hidden=""[^>]*id="[^"]*-content-handbags"/);
  });
});
