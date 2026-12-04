export type HandbagBuySessionRecord = {
  id: number;
  name: string;
  createdAt: Date | string | number | null;
};

export type HandbagSavedBuyRow = {
  id: number;
  sessionId: number;
  style: string;
  colour: string;
  auQty: number;
  usaQty: number;
  nycQty: number;
};

export type HandbagCurrentRangeRow = {
  style: string;
  colour: string;
  material?: string | null;
  status?: string | null;
};

export type HandbagBuySummary = {
  auQty: number;
  usaQty: number;
  nycQty: number;
  totalUnits: number;
  savedRowCount: number;
  boughtRowCount: number;
  colourwayCount: number;
};

/** Exact saved handbag identity: no case folding, trimming, or footwear joins. */
export function handbagBuyColourwayKey(style: string, colour: string): string {
  return JSON.stringify([style, colour]);
}

export function summarizeHandbagBuys(
  rows: readonly HandbagSavedBuyRow[]
): HandbagBuySummary {
  const summary: HandbagBuySummary = {
    auQty: 0,
    usaQty: 0,
    nycQty: 0,
    totalUnits: 0,
    savedRowCount: rows.length,
    boughtRowCount: 0,
    colourwayCount: 0,
  };
  const colourways = new Set<string>();
  for (const row of rows) {
    summary.auQty += row.auQty;
    summary.usaQty += row.usaQty;
    summary.nycQty += row.nycQty;
    if (row.auQty > 0 || row.usaQty > 0 || row.nycQty > 0) {
      summary.boughtRowCount += 1;
    }
    colourways.add(handbagBuyColourwayKey(row.style, row.colour));
  }
  summary.totalUnits = summary.auQty + summary.usaQty + summary.nycQty;
  summary.colourwayCount = colourways.size;
  return summary;
}

function sessionTimestamp(value: HandbagBuySessionRecord["createdAt"]): number {
  if (value === null) return Number.NEGATIVE_INFINITY;
  const timestamp = (value instanceof Date ? value : new Date(value)).getTime();
  return Number.isFinite(timestamp) ? timestamp : Number.NEGATIVE_INFINITY;
}

export function formatHandbagBuySessionDate(
  value: HandbagBuySessionRecord["createdAt"]
): { label: string; dateTime?: string } {
  const timestamp = sessionTimestamp(value);
  if (!Number.isFinite(timestamp)) return { label: "Date unavailable" };
  const date = new Date(timestamp);
  return {
    label: date.toLocaleDateString("en-AU", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    dateTime: date.toISOString(),
  };
}

export type HandbagBuyDisplayRow = HandbagSavedBuyRow & {
  currentMaterial: string | null;
  rangeStatus: "active" | "cancelled" | "missing" | "unavailable";
};

function compareLabels(a: string, b: string): number {
  return (
    a.localeCompare(b, "en", { sensitivity: "variant" }) ||
    (a < b ? -1 : a > b ? 1 : 0)
  );
}

/** All saved rows survive, including cancelled, missing and zero-quantity rows. */
export function buildHandbagBuySessions(
  sessions: readonly HandbagBuySessionRecord[],
  items: readonly HandbagSavedBuyRow[],
  currentRange?: readonly HandbagCurrentRangeRow[]
) {
  const rangeByKey =
    currentRange === undefined
      ? undefined
      : new Map(
          currentRange.map(row => [
            handbagBuyColourwayKey(row.style, row.colour),
            row,
          ])
        );
  const rows: HandbagBuyDisplayRow[] = items.map(item => {
    const current = rangeByKey?.get(
      handbagBuyColourwayKey(item.style, item.colour)
    );
    return {
      ...item,
      currentMaterial: current?.material ?? null,
      rangeStatus:
        rangeByKey === undefined
          ? "unavailable"
          : !current
            ? "missing"
            : current.status?.trim().toLowerCase() === "cancelled"
              ? "cancelled"
              : "active",
    };
  });
  rows.sort(
    (a, b) =>
      compareLabels(a.style, b.style) ||
      compareLabels(a.colour, b.colour) ||
      a.id - b.id
  );
  const rowsBySession = new Map<number, HandbagBuyDisplayRow[]>();
  for (const row of rows) {
    const group = rowsBySession.get(row.sessionId) ?? [];
    group.push(row);
    rowsBySession.set(row.sessionId, group);
  }
  const savedSessionIds = new Set(sessions.map(session => session.id));
  const sortedSessions = [...sessions].sort((a, b) => {
    const aTime = sessionTimestamp(a.createdAt);
    const bTime = sessionTimestamp(b.createdAt);
    return (aTime === bTime ? 0 : aTime > bTime ? -1 : 1) || b.id - a.id;
  });
  return {
    sessions: sortedSessions.map(session => {
      const sessionItems = rowsBySession.get(session.id) ?? [];
      return {
        ...session,
        items: sessionItems,
        summary: summarizeHandbagBuys(sessionItems),
      };
    }),
    summary: summarizeHandbagBuys(
      rows.filter(row => savedSessionIds.has(row.sessionId))
    ),
    // Never invent a session or silently discard rows if the saved data is inconsistent.
    unassignedItems: rows.filter(row => !savedSessionIds.has(row.sessionId)),
  };
}

/** A saved numeric zero is a dash in this read-only viewer, not an absent row. */
export function formatHandbagBuyQuantity(quantity: number): string {
  return quantity === 0 ? "—" : quantity.toLocaleString("en-AU");
}
