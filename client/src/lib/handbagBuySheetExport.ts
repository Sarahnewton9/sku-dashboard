import * as XLSX from "xlsx-js-style";
import {
  handbagBuyColourwayKey,
  type HandbagBuySessionRecord,
  type HandbagCurrentRangeRow,
  type HandbagSavedBuyRow,
} from "@shared/handbagBuySessions";

export type HandbagBuySheetTotals = {
  auQty: number;
  usaQty: number;
  nycQty: number;
  totalUnits: number;
};

export type HandbagBuySheetWorkbook = {
  wb: XLSX.WorkBook;
  fileName: string;
  rowCount: number;
  excludedRowCount: number;
  totals: HandbagBuySheetTotals;
};

function safeSessionName(session: HandbagBuySessionRecord): string {
  const safe = session.name
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/g, "_")
    .trim()
    .slice(0, 100)
    // Do not leave half of a surrogate pair at the truncation boundary.
    .replace(/[\ud800-\udbff]$/, "")
    .replace(/[. ]+$/, "");
  return safe.replace(/[_.\s]/g, "") ? safe : `Session_${session.id}`;
}

function exportColour(
  colour: string,
  material: string | null | undefined
): string {
  const label = material?.trim() ?? "";
  if (!label) return colour;
  const escaped = label
    .split(/\s+/)
    .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  // Slash is a label boundary too: DOVE NAPPA/DOVE already contains NAPPA.
  // Do not split or rewrite genuine slash colours, or match partial materials.
  const alreadyIncluded = new RegExp(
    `(?:^|[\\s/])${escaped}(?=$|[\\s/])`,
    "i"
  ).test(colour);
  return alreadyIncluded ? colour : colour ? `${colour} ${label}` : label;
}

function checkedSum(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) {
    throw new Error(
      "Handbag buy quantities exceed the safe integer limit. Please correct the saved quantities before exporting."
    );
  }
  return sum;
}

function validateQuantities(item: HandbagSavedBuyRow): number {
  for (const market of ["auQty", "usaQty", "nycQty"] as const) {
    if (!Number.isSafeInteger(item[market]) || item[market] < 0) {
      throw new Error(
        `Invalid ${market} quantity for handbag buy row ${item.id} (${item.style} / ${item.colour}). Quantities must be finite, nonnegative safe integers.`
      );
    }
  }
  return checkedSum(checkedSum(item.auQty, item.usaQty), item.nycQty);
}

function compareLabels(a: string, b: string): number {
  return (
    a.localeCompare(b, "en", { sensitivity: "variant" }) ||
    (a < b ? -1 : a > b ? 1 : 0)
  );
}

/** Conservative Calibri 12 wrapping estimate, including long unbroken names. */
function wrappedLines(value: string | number, width: number): number {
  const capacity = Math.max(1, Math.floor(width * 0.8));
  return String(value)
    .split(/\r\n|[\r\n]/)
    .reduce((total, paragraph) => {
      let lines = 1;
      let used = 0;
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const length = Array.from(word).length;
        if (used > 0 && used + 1 + length <= capacity) {
          used += 1 + length;
        } else {
          if (used > 0) lines += 1;
          lines += Math.floor((length - 1) / capacity);
          used = ((length - 1) % capacity) + 1;
        }
      }
      return total + lines;
    }, 0);
}

/**
 * Export one global handbag session using only its saved market quantities.
 * Current range supplies exact-identity availability and material, never buys,
 * footwear data, costs or a season. The caller owns writing/downloading wb.
 */
export function buildHandbagBuySessionWorkbook(
  session: HandbagBuySessionRecord,
  items: readonly HandbagSavedBuyRow[],
  range: readonly HandbagCurrentRangeRow[]
): HandbagBuySheetWorkbook {
  const rangeByKey = new Map(
    range.map(row => [handbagBuyColourwayKey(row.style, row.colour), row])
  );
  const rows: Array<{
    style: string;
    colour: string;
    auQty: number;
    usaQty: number;
    nycQty: number;
    totalUnits: number;
  }> = [];
  let excludedRowCount = 0;

  for (const item of items) {
    // Required even when the caller supplies every session's rows.
    if (item.sessionId !== session.id) continue;
    // Validate every matching-session row, even missing/cancelled/zero rows.
    const totalUnits = validateQuantities(item);
    if (totalUnits === 0) continue;
    const current = rangeByKey.get(
      handbagBuyColourwayKey(item.style, item.colour)
    );
    const status = current?.status?.trim().toLowerCase();
    if (!current || status === "cancelled" || status === "deleted") {
      excludedRowCount += 1;
      continue;
    }
    rows.push({
      style: item.style,
      colour: exportColour(item.colour, current.material),
      auQty: item.auQty,
      usaQty: item.usaQty,
      nycQty: item.nycQty,
      totalUnits,
    });
  }

  if (rows.length === 0) {
    throw new Error(
      "No active handbags with positive quantities in this session. Missing, deleted or cancelled colourways have been excluded."
    );
  }
  rows.sort(
    (a, b) =>
      compareLabels(a.style, b.style) || compareLabels(a.colour, b.colour)
  );

  const totals: HandbagBuySheetTotals = {
    auQty: 0,
    usaQty: 0,
    nycQty: 0,
    totalUnits: 0,
  };
  for (const row of rows) {
    totals.auQty = checkedSum(totals.auQty, row.auQty);
    totals.usaQty = checkedSum(totals.usaQty, row.usaQty);
    totals.nycQty = checkedSum(totals.nycQty, row.nycQty);
    totals.totalUnits = checkedSum(totals.totalUnits, row.totalUnits);
  }

  const hasNyc = rows.some(row => row.nycQty > 0);
  const headers = [
    "CATEGORY",
    "STYLE",
    "COLOUR",
    "AU QTY",
    "USA QTY",
    ...(hasNyc ? ["NYC QTY"] : []),
    "TOTAL QTY",
  ];
  const title = `TONY BIANCO — HANDBAGS BUY SHEET — ${session.name}`;
  const sheetRows: Array<Array<string | number>> = [
    [title, ...Array<string>(headers.length - 1).fill("")],
    Array<string>(headers.length).fill(""),
    headers,
    ...rows.map(row => [
      "HANDBAGS",
      row.style,
      row.colour,
      row.auQty,
      row.usaQty,
      ...(hasNyc ? [row.nycQty] : []),
      row.totalUnits,
    ]),
    [
      "TOTAL",
      "",
      "",
      totals.auQty,
      totals.usaQty,
      ...(hasNyc ? [totals.nycQty] : []),
      totals.totalUnits,
    ],
  ];
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  const widths = [
    20.875,
    32.875,
    55.875,
    12.875,
    12.875,
    ...(hasNyc ? [12.875] : []),
    14.875,
  ];
  ws["!cols"] = widths.map(wch => ({ wch }));
  ws["!rows"] = sheetRows.map((row, index) => {
    if (index === 1) return { hpt: 15.95 };
    const lines =
      index === 0
        ? wrappedLines(
            title,
            widths.reduce((sum, width) => sum + width, 0)
          )
        : Math.max(
            ...row.map((value, column) => wrappedLines(value, widths[column]))
          );
    return { hpt: Math.max(index === 0 ? 32 : 26, lines * 18 + 8) };
  });
  ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } }];
  // Header and data only; never let filtering/sorting consume the grand total.
  ws["!autofilter"] = {
    ref: XLSX.utils.encode_range({
      s: { r: 2, c: 0 },
      e: { r: rows.length + 2, c: headers.length - 1 },
    }),
  };

  for (let r = 0; r < sheetRows.length; r += 1) {
    for (let c = 0; c < headers.length; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      // Explicit text cells preserve formula-like user labels without evaluating
      // them or adding visible apostrophes to the saved style/colour/session name.
      if (typeof sheetRows[r][c] === "string") {
        cell.t = "s";
        cell.v = sheetRows[r][c];
        delete cell.f;
      }
      const dark = r === 0 || r === 2;
      const numeric = c >= 3;
      cell.s = {
        font: {
          name: "Calibri",
          sz: 12,
          bold: dark,
          ...(dark ? { color: { rgb: "FFFFFF" } } : {}),
        },
        ...(dark
          ? { fill: { patternType: "solid", fgColor: { rgb: "1A1A1A" } } }
          : {}),
        alignment: {
          horizontal: dark || numeric ? "center" : "left",
          vertical: "center",
          wrapText: true,
        },
        ...(numeric && r >= 3 ? { numFmt: "0" } : {}),
      };
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Buy Sheet");
  return {
    wb,
    fileName: `HANDBAGS_${safeSessionName(session)}_BUY.xlsx`,
    rowCount: rows.length,
    excludedRowCount,
    totals,
  };
}
