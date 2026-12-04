import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";
import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import { buildHandbagBuySessionWorkbook } from "../client/src/lib/handbagBuySheetExport";
import type {
  HandbagBuySessionRecord,
  HandbagCurrentRangeRow,
  HandbagSavedBuyRow,
} from "@shared/handbagBuySessions";

const session: HandbagBuySessionRecord = {
  id: 7,
  name: "30.04 AU",
  createdAt: null,
};
const buy = (values: Partial<HandbagSavedBuyRow> = {}): HandbagSavedBuyRow => ({
  id: 1,
  sessionId: 7,
  style: "ARIA",
  colour: "BLACK",
  auQty: 0,
  usaQty: 0,
  nycQty: 0,
  ...values,
});
const current = (
  values: Partial<HandbagCurrentRangeRow> = {}
): HandbagCurrentRangeRow => ({
  style: "ARIA",
  colour: "BLACK",
  material: "PONY",
  status: "active",
  ...values,
});
const exportSheet = (
  items: readonly HandbagSavedBuyRow[],
  range: readonly HandbagCurrentRangeRow[] = [current()],
  namedSession = session
) => {
  const result = buildHandbagBuySessionWorkbook(namedSession, items, range);
  const buffer = XLSX.write(result.wb, {
    type: "buffer",
    bookType: "xlsx",
    cellStyles: true,
  }) as Buffer;
  const reread = XLSX.read(buffer, { type: "buffer", cellStyles: true });
  const ws = reread.Sheets["Buy Sheet"];
  const cells = XLSX.utils.sheet_to_json<Array<string | number>>(ws, {
    header: 1,
    defval: "",
    raw: true,
  });
  return { ...result, buffer, reread, ws, cells };
};

describe("handbag buy-sheet workbook", () => {
  it("round-trips saved AU/USA/NYC quantities and a single grand total, never other session buys", () => {
    const result = exportSheet(
      [
        buy({ id: 1, auQty: 10 }),
        buy({ id: 2, style: "BEA", colour: "WHITE", usaQty: 4 }),
        buy({
          id: 3,
          style: "CLIO",
          colour: "RED",
          auQty: 2,
          usaQty: 3,
          nycQty: 7,
        }),
        buy({ id: 4, sessionId: 8, auQty: 999, usaQty: 999, nycQty: 999 }),
        buy({ id: 5 }),
      ],
      [
        current(),
        current({ style: "BEA", colour: "WHITE", material: null }),
        current({ style: "CLIO", colour: "RED", material: "NAPPA" }),
      ]
    );
    expect(result.reread.SheetNames).toEqual(["Buy Sheet"]);
    expect(result.rowCount).toBe(3);
    expect(result.excludedRowCount).toBe(0);
    expect(result.totals).toEqual({
      auQty: 12,
      usaQty: 7,
      nycQty: 7,
      totalUnits: 26,
    });
    expect(result.fileName).toBe("HANDBAGS_30.04 AU_BUY.xlsx");
    expect(result.cells).toEqual([
      ["TONY BIANCO — HANDBAGS BUY SHEET — 30.04 AU", "", "", "", "", "", ""],
      ["", "", "", "", "", "", ""],
      [
        "CATEGORY",
        "STYLE",
        "COLOUR",
        "AU QTY",
        "USA QTY",
        "NYC QTY",
        "TOTAL QTY",
      ],
      ["HANDBAGS", "ARIA", "BLACK PONY", 10, 0, 0, 10],
      ["HANDBAGS", "BEA", "WHITE", 0, 4, 0, 4],
      ["HANDBAGS", "CLIO", "RED NAPPA", 2, 3, 7, 12],
      ["TOTAL", "", "", 12, 7, 7, 26],
    ]);
    expect(result.ws["!merges"]).toEqual([
      { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    ]);
    expect(result.ws["!autofilter"]?.ref).toBe("A3:G6");
  });

  it("always includes AU and USA; omits NYC unless an exported row has NYC units", () => {
    const result = exportSheet(
      [
        buy({ usaQty: 5 }),
        buy({ id: 2, colour: "MISSING", nycQty: 200 }),
        buy({ id: 3, colour: "CANCELLED", nycQty: 200 }),
        buy({ id: 4, sessionId: 999, nycQty: 200 }),
      ],
      [current(), current({ colour: "CANCELLED", status: "cancelled" })]
    );
    expect(result.cells[2]).toEqual([
      "CATEGORY",
      "STYLE",
      "COLOUR",
      "AU QTY",
      "USA QTY",
      "TOTAL QTY",
    ]);
    expect(result.cells[3]).toEqual([
      "HANDBAGS",
      "ARIA",
      "BLACK PONY",
      0,
      5,
      5,
    ]);
    expect(result.cells[4]).toEqual(["TOTAL", "", "", 0, 5, 5]);
    expect(result.totals).toEqual({
      auQty: 0,
      usaQty: 5,
      nycQty: 0,
      totalUnits: 5,
    });
    expect(result.excludedRowCount).toBe(2);
    expect(result.ws["!autofilter"]?.ref).toBe("A3:F4");
  });

  it("exports an NYC-only buy instead of treating AU zero as empty", () => {
    const result = exportSheet([buy({ nycQty: 9 })]);
    expect(result.cells[2]).toContain("NYC QTY");
    expect(result.cells[3]).toEqual([
      "HANDBAGS",
      "ARIA",
      "BLACK PONY",
      0,
      0,
      9,
      9,
    ]);
    expect(result.totals).toEqual({
      auQty: 0,
      usaQty: 0,
      nycQty: 9,
      totalUnits: 9,
    });
  });

  it("excludes missing, cancelled and status-deleted positive rows, counting only this session's positive exclusions", () => {
    const result = exportSheet(
      [
        buy({ auQty: 2 }),
        buy({ id: 2, colour: "CANCELLED", auQty: 10 }),
        buy({ id: 3, colour: "DELETED", usaQty: 11 }),
        buy({ id: 4, colour: "MISSING", nycQty: 12 }),
        buy({ id: 5, colour: "MISSING ZERO" }),
        buy({ id: 6, colour: "CANCELLED" }),
        buy({ id: 7, sessionId: 22, colour: "DELETED", auQty: 13 }),
      ],
      [
        current(),
        current({ colour: "CANCELLED", status: "  CaNcElLeD  " }),
        current({ colour: "DELETED", status: " DELETED " }),
      ]
    );
    expect(result.rowCount).toBe(1);
    expect(result.excludedRowCount).toBe(3);
    expect(result.totals.totalUnits).toBe(2);
    expect(result.cells.slice(3)).toHaveLength(2);
  });

  it("uses JSON style/colour tuples with exact case/whitespace and no separator collisions", () => {
    const result = exportSheet(
      [
        buy({ style: "Aria", auQty: 1 }),
        buy({ id: 2, style: "ARIA ", auQty: 2 }),
        buy({ id: 3, colour: "black", auQty: 3 }),
        buy({ id: 4, style: "A|B", colour: "C", auQty: 4 }),
        buy({ id: 5, style: "A", colour: "B|C", usaQty: 5 }),
      ],
      [
        current(),
        current({ style: "A|B", colour: "C", material: "PONY" }),
        current({ style: "A", colour: "B|C", material: "NAPPA" }),
      ]
    );
    expect(result.excludedRowCount).toBe(3);
    expect(result.cells.slice(3, -1)).toEqual([
      ["HANDBAGS", "A", "B|C NAPPA", 0, 5, 5],
      ["HANDBAGS", "A|B", "C PONY", 4, 0, 4],
    ]);
  });

  it.each([
    ["BLACK SUEDE", "SUEDE", "BLACK SUEDE"],
    ["BLACK suede", "SUEDE", "BLACK suede"],
    ["BLACK", "PONY", "BLACK PONY"],
    ["DOVE NAPPA/DOVE", "NAPPA", "DOVE NAPPA/DOVE"],
    ["BLACK/WHITE", "NAPPA", "BLACK/WHITE NAPPA"],
    ["BLACK/WHITE", "", "BLACK/WHITE"],
    ["BLACK/WHITE", null, "BLACK/WHITE"],
    ["BLACK/WHITE", "  ", "BLACK/WHITE"],
    ["BLACK PONYHAIR", "PONY", "BLACK PONYHAIR PONY"],
    ["BLACK SUEDE", "SUE", "BLACK SUEDE SUE"],
    ["BLACK   SOFT\tNAPPA", "soft nappa", "BLACK   SOFT\tNAPPA"],
    ["BLACK (NAPPA)", "(NAPPA)", "BLACK (NAPPA)"],
    ["BLACK", "  PONY  ", "BLACK PONY"],
  ])(
    "combines colour %s with material %s without duplication or rewriting slash colours",
    (colour, material, expected) => {
      const result = exportSheet(
        [buy({ colour, auQty: 1 })],
        [current({ colour, material })]
      );
      expect(result.cells[3][2]).toBe(expected);
    }
  );

  it("sorts alphabetically by style then the combined export colour, not raw saved colour", () => {
    const result = exportSheet(
      [
        buy({ id: 1, style: "ZOE", auQty: 1 }),
        buy({ id: 2, colour: "BLACK", auQty: 2 }),
        buy({ id: 3, colour: "BLACK PONY", usaQty: 3 }),
      ],
      [
        current({ style: "ZOE" }),
        current({ material: "SUEDE" }),
        current({ colour: "BLACK PONY", material: null }),
      ]
    );
    expect(result.cells.slice(3, -1).map(row => [row[1], row[2]])).toEqual([
      ["ARIA", "BLACK PONY"],
      ["ARIA", "BLACK SUEDE"],
      ["ZOE", "BLACK PONY"],
    ]);
  });

  it.each([
    ["no saved rows", [], [current()]],
    ["zero rows", [buy()], [current()]],
    ["another session", [buy({ sessionId: 999, auQty: 1 })], [current()]],
    ["missing range", [buy({ auQty: 1 })], []],
    [
      "cancelled range",
      [buy({ auQty: 1 })],
      [current({ status: "cancelled" })],
    ],
    ["deleted range", [buy({ auQty: 1 })], [current({ status: "deleted" })]],
  ])(
    "throws a readable no-active-positive error for %s",
    (_label, items, range) => {
      expect(() =>
        buildHandbagBuySessionWorkbook(
          session,
          items as HandbagSavedBuyRow[],
          range as HandbagCurrentRangeRow[]
        )
      ).toThrow(
        /No active handbags with positive quantities.*Missing, deleted or cancelled/i
      );
    }
  );

  it.each(["auQty", "usaQty", "nycQty"] as const)(
    "rejects invalid %s on any matching-session buy before making a file",
    market => {
      for (const invalid of [
        -1,
        0.5,
        NaN,
        Infinity,
        -Infinity,
        Number.MAX_SAFE_INTEGER + 1,
        "4",
        null,
        undefined,
      ]) {
        for (const status of ["active", "cancelled", "deleted"]) {
          expect(() =>
            buildHandbagBuySessionWorkbook(
              session,
              [buy({ [market]: invalid } as Partial<HandbagSavedBuyRow>)],
              [current({ status })]
            )
          ).toThrow(/Invalid .*quantity.*finite, nonnegative safe integers/);
        }
        expect(() =>
          buildHandbagBuySessionWorkbook(
            session,
            [buy({ [market]: invalid } as Partial<HandbagSavedBuyRow>)],
            []
          )
        ).toThrow(/Invalid .*quantity/);
      }
    }
  );

  it("ignores invalid quantities belonging to other sessions", () => {
    const result = exportSheet([
      buy({ auQty: 1 }),
      buy({ id: 2, sessionId: 9, auQty: NaN, nycQty: -4 }),
    ]);
    expect(result.totals.totalUnits).toBe(1);
    expect(result.excludedRowCount).toBe(0);
  });

  it("rejects unsafe row or accumulated totals rather than silently rounding them", () => {
    expect(() =>
      buildHandbagBuySessionWorkbook(
        session,
        [buy({ auQty: Number.MAX_SAFE_INTEGER, usaQty: 1 })],
        [current()]
      )
    ).toThrow(/safe integer limit/);
    expect(() =>
      buildHandbagBuySessionWorkbook(
        session,
        [buy({ auQty: Number.MAX_SAFE_INTEGER }), buy({ id: 2, usaQty: 1 })],
        [current()]
      )
    ).toThrow(/safe integer limit/);
  });

  it("sanitizes Windows filename characters and controls, with no inferred season", () => {
    const name = '  Winter/Global\\Buy: "AU"<>|?*\u0000\n\u007f\u0085  ';
    const result = exportSheet([buy({ auQty: 1 })], [current()], {
      ...session,
      name,
    });
    expect(result.fileName).toMatch(/^HANDBAGS_Winter_Global_Buy_/);
    expect(result.fileName).toMatch(/_BUY\.xlsx$/);
    expect(result.fileName).not.toMatch(
      /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]/
    );
    expect(result.cells[0][0]).toBe(
      `TONY BIANCO — HANDBAGS BUY SHEET — ${name}`
    );
  });

  it.each(["", "   ", "...", "/\\:*?<>|\u0000", "___"])(
    "uses a session-id fallback for unusable name %j",
    name => {
      expect(
        exportSheet([buy({ auQty: 1 })], [current()], { ...session, name })
          .fileName
      ).toBe("HANDBAGS_Session_7_BUY.xlsx");
    }
  );

  it("caps the safe session-name segment at 100 characters and removes trailing dots", () => {
    const long = exportSheet([buy({ auQty: 1 })], [current()], {
      ...session,
      name: "Z".repeat(150),
    });
    expect(long.fileName).toBe(`HANDBAGS_${"Z".repeat(100)}_BUY.xlsx`);
    expect(
      exportSheet([buy({ auQty: 1 })], [current()], {
        ...session,
        name: "April... ",
      }).fileName
    ).toBe("HANDBAGS_April_BUY.xlsx");
  });

  it("does not mutate frozen session, items, range or quantities, and does not leak footwear/cost/season metadata", () => {
    const saved = Object.freeze({
      ...buy({ usaQty: 3 }),
      leather: "WRONG",
      qty: 999,
      laQty: 999,
    });
    const rangeRow = Object.freeze({
      ...current(),
      auQty: 777,
      cost: 80,
      last: "WRONG",
      size11: true,
      seasonality: "W99",
      ap21SkuColour: "WRONG",
    });
    const frozenSession = Object.freeze({ ...session });
    const items = Object.freeze([saved]);
    const range = Object.freeze([rangeRow]);
    const before = JSON.stringify({ frozenSession, items, range });
    const result = exportSheet(items, range, frozenSession);
    expect(JSON.stringify({ frozenSession, items, range })).toBe(before);
    expect(result.cells[3]).toEqual([
      "HANDBAGS",
      "ARIA",
      "BLACK PONY",
      0,
      3,
      3,
    ]);
    expect(JSON.stringify(result.cells)).not.toMatch(
      /WRONG|W99|AP21|COST|SIZE 11|LAST|LA QTY/
    );
    expect(result.fileName).toBe("HANDBAGS_30.04 AU_BUY.xlsx");
  });

  it.each(["=1+1", "+SUM(1,2)", "-1+2", "@SUM(A1)"])(
    "round-trips formula-like labels as literal strings: %s",
    async label => {
      const result = exportSheet(
        [buy({ style: label, colour: label, auQty: 1 })],
        [current({ style: label, colour: label, material: label })],
        { ...session, name: label }
      );
      for (const address of ["A1", "B4", "C4"]) {
        expect(result.ws[address].t).toBe("s");
        expect(result.ws[address].f).toBeUndefined();
      }
      expect(result.ws.B4.v).toBe(label);
      expect(result.ws.C4.v).toBe(label);
      const zip = await JSZip.loadAsync(result.buffer);
      expect(
        await zip.file("xl/worksheets/sheet1.xml")!.async("string")
      ).not.toMatch(/<f(?:\s|>)/);
    }
  );

  it("serializes centered numeric headers/cells/totals, Calibri 12 and dark white-text headers, with plain wrapped data", async () => {
    const result = exportSheet([buy({ auQty: 2, nycQty: 3 })]);
    const zip = await JSZip.loadAsync(result.buffer);
    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "",
    });
    const styleXml = parser.parse(
      await zip.file("xl/styles.xml")!.async("string")
    ).styleSheet;
    const sheetXml = parser.parse(
      await zip.file("xl/worksheets/sheet1.xml")!.async("string")
    ).worksheet;
    const xfs = styleXml.cellXfs.xf;
    const fonts = styleXml.fonts.font;
    const fills = styleXml.fills.fill;
    const allCells = sheetXml.sheetData.row.flatMap(
      (row: { c: unknown }) => row.c
    );
    const cellStyle = (address: string) =>
      xfs[Number(allCells.find((cell: { r: string }) => cell.r === address).s)];
    for (const address of [
      "D3",
      "E3",
      "F3",
      "G3",
      "D4",
      "E4",
      "F4",
      "G4",
      "D5",
      "E5",
      "F5",
      "G5",
    ]) {
      expect(cellStyle(address).alignment).toMatchObject({
        horizontal: "center",
        vertical: "center",
        wrapText: "true",
      });
    }
    for (const address of ["A1", "A3", "D3"]) {
      const style = cellStyle(address);
      expect(fonts[Number(style.fontId)]).toMatchObject({
        name: { val: "Calibri" },
        sz: { val: "12" },
        color: { rgb: "FFFFFF" },
      });
      expect(fills[Number(style.fillId)].patternFill).toMatchObject({
        patternType: "solid",
        fgColor: { rgb: "FF1A1A1A" },
      });
    }
    for (const address of ["A4", "B4", "C4", "D4", "A5"]) {
      const style = cellStyle(address);
      expect(fonts[Number(style.fontId)]).toMatchObject({
        name: { val: "Calibri" },
        sz: { val: "12" },
      });
      expect(Number(style.fillId)).toBe(0);
      expect(style.alignment.wrapText).toBe("true");
    }
  });

  it("uses generous columns and calculated wrapped row heights for long style, colour and title", () => {
    const style = "EXCEPTIONALLY LONG HANDBAG STYLE NAME ".repeat(4);
    const colour = "BLACK/WHITE ".repeat(12);
    const result = exportSheet(
      [buy({ style, colour, auQty: 1 })],
      [current({ style, colour, material: "NAPPA" })],
      { ...session, name: "Long session ".repeat(30) }
    );
    const original = result.wb.Sheets["Buy Sheet"];
    expect(original["!cols"]![1].wch).toBeGreaterThan(30);
    expect(original["!cols"]![2].wch).toBeGreaterThan(50);
    expect(original["!rows"]![3].hpt).toBeGreaterThan(90);
    expect(original["!rows"]![0].hpt).toBeGreaterThan(32);
    expect(result.ws["!rows"]![3].hpt).toBe(original["!rows"]![3].hpt);
    expect(result.cells[3][1]).toBe(style);
    expect(result.cells[3][2]).toBe(`${colour} NAPPA`);
  });
});
