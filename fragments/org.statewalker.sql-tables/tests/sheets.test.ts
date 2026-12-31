// Where the table stands in a tab of an Excel file, and which formulas have no result.

import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { sheetsOf } from "../src/engine/sheets.js";

/** A file with one tab per `tabs`: its rows, by their number, as cells of XML. */
function book(tabs: Record<string, string>) {
  const names = Object.keys(tabs);
  const file: Record<string, Uint8Array> = {
    "xl/workbook.xml": strToU8(
      `<workbook><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="r${i}"/>`).join("")}</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<Relationships>${names.map((_, i) => `<Relationship Id="r${i}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
    ),
  };
  names.forEach((n, i) => {
    file[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      `<worksheet><sheetData>${tabs[n]}</sheetData></worksheet>`,
    );
  });
  return zipSync(file);
}
const row = (at: number, cells: Record<string, string | number>) =>
  `<row r="${at}">${Object.entries(cells)
    .map(([c, v]) =>
      typeof v === "number"
        ? `<c r="${c}${at}"><v>${v}</v></c>`
        : `<c r="${c}${at}" t="inlineStr"><is><t>${v}</t></is></c>`,
    )
    .join("")}</row>`;

test("the table starts under a title, a date and an empty row, and may stand aside", async () => {
  const data = [
    row(1, { B: "Costs of the house" }),
    row(2, { B: 46000 }),
    row(4, { B: "room", C: "cost", D: "note" }),
    row(5, { B: "Kitchen", C: 40, D: "a" }),
    row(6, { B: "Bath", C: 25 }),
  ].join("");
  expect(await sheetsOf(book({ "Costs &amp; more": data, Empty: "" }))).toEqual([
    { name: "Costs & more", range: "B4:D6", header: true, unsaved: 0 },
    { name: "Empty", unsaved: 0 },
  ]);
});

test("a tab of numbers alone has no names of columns", async () => {
  const data = row(1, { A: 1, B: 2 }) + row(2, { A: 3, B: 4 });
  expect(await sheetsOf(book({ N: data }))).toEqual([
    { name: "N", range: "A1:B2", header: false, unsaved: 0 },
  ]);
});

test("years name columns above numbers, and are data above years", async () => {
  const costs = row(1, { A: "Item", B: 2025, C: 2026 }) + row(2, { A: "Roof", B: 10, C: 20 });
  const born = row(1, { A: "Ann", B: 1990 }) + row(2, { A: "Bob", B: 1985 });
  const found = await sheetsOf(book({ costs, born, told: costs }), { told: "$b$1:c2" });
  expect(found.map(({ range, header }) => [range, header])).toEqual([
    ["A1:C2", true],
    ["A1:B2", false],
    // without the words the years might be data
    ["B1:C2", false],
  ]);
});

test("a column that is filled far down only is of the table", async () => {
  const rows = Array.from({ length: 200 }, (_, i) =>
    row(i + 2, { A: "a", B: i, ...(i === 150 ? { D: "late" } : {}) }),
  );
  const [sheet] = await sheetsOf(book({ L: row(1, { A: "x", B: "y" }) + rows.join("") }));
  expect(sheet?.range).toBe("A1:D201");
});

test("formulas without a result are counted; one whose result is the empty text has it", async () => {
  const cells = [
    '<c r="A1"><f>1+1</f><v>2</v></c>',
    '<c r="B1"><f>1+1</f><v></v></c>',
    '<c r="C1"><f>1+1</f></c>',
    '<c r="D1" t="str"><f>""</f><v></v></c>',
    '<c r="E1"><f t="shared" si="0"/></c>',
  ];
  const [sheet] = await sheetsOf(book({ F: `<row r="1">${cells.join("")}</row>` }));
  expect(sheet?.unsaved).toBe(3);
});
