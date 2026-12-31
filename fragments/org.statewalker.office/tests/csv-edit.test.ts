// The cells of a CSV file changed by their names: only their fields are written.

import type { DocumentEdit } from "@statewalker/system.files/api";
import { notEdited } from "@statewalker/system.files/content";
import { expect, test } from "vitest";
import { csvCells, editCsv } from "../src/csv/edit.js";

const utf8 = (text: string) => new TextEncoder().encode(text);
const run = (text: string | Uint8Array, edits: DocumentEdit[], name = "a.csv") => {
  const made = editCsv(name, typeof text === "string" ? utf8(text) : text, edits);
  return { ...made, text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(made.bytes) };
};
const set = (cell: string, value: string | number | boolean): DocumentEdit => ({
  do: "set-cells",
  cells: [{ cell, value }],
});
const refused = (text: string, edit: DocumentEdit) => {
  try {
    run(text, [edit]);
  } catch (e) {
    return `${notEdited(e)?.code} ${notEdited(e)?.data.what ?? ""}`;
  }
  return "not refused";
};

test("only the field that changes is written, as the file writes its own", () => {
  const text = 'id;"name";price\r\n007;"Tea ""green""";1,5\r\n\r\n008;Milk\r\n';
  const { text: next, places } = run(text, [
    set("B2", 'Oil "raw"'),
    set("C4", "2,5"),
    set("A2", 7),
  ]);
  expect(next).toBe('id;"name";price\r\n7;"Oil ""raw""";1,5\r\n\r\n008;Milk;2,5\r\n');
  expect(places).toEqual([
    { edit: 1, where: "B2", before: 'Tea "green"', after: 'Oil "raw"' },
    { edit: 2, where: "C4", before: "", after: "2,5" },
    { edit: 3, where: "A2", before: "007", after: "7" },
  ]);
  // what parts fields is put in quotes
  expect(run("a,b\n1,2", [set("A2", "x,y\nz")]).text).toBe('a,b\n"x,y\nz",2');
});

test("rows go under the last one, whether it ends or not", () => {
  const edit: DocumentEdit = { do: "add-rows", rows: [["x", true], ["y"]] };
  expect(run("a,b\n1,2", [edit]).text).toBe("a,b\n1,2\nx,TRUE\ny,\n");
  expect(run("a\tb\r\n", [edit], "a.tsv")).toMatchObject({
    text: "a\tb\r\nx\tTRUE\r\ny\t\r\n",
    places: [{ edit: 1, where: "Rows 2–3", after: "x | true\ny" }],
  });
  expect(run("", [edit]).text).toBe("x,TRUE\ny\n");
  expect(run("a,b\n", [set("B2", "z")]).text).toBe("a,b\n,z\n");
});

test("the file keeps its encoding", () => {
  expect(run("\ufeffä,b\n", [set("B1", "ö")]).text).toBe("\ufeffä,ö\n");
  const wide = Uint8Array.from([0xff, 0xfe, 0xe4, 0, 0x2c, 0, 0x62, 0]);
  expect([...run(wide, [set("B1", "ö")]).bytes]).toEqual([0xff, 0xfe, 0xe4, 0, 0x2c, 0, 0xf6, 0]);
  const old = Uint8Array.from([0xe4, 0x2c, 0x62]);
  expect([...run(old, [set("B1", "ö€")]).bytes]).toEqual([0xe4, 0x2c, 0xf6, 0x80]);
  // a letter it has none for: nobody knows which encoding it is
  expect(() => run(old, [set("B1", "я")])).toThrow("cannot-change");
});

test("what parts the fields stays what it was", () => {
  const tabs = "City, Country\tPop\nParis, France\t2\n";
  expect(run(tabs, [set("B2", 3)], "a.tsv").text).toBe("City, Country\tPop\nParis, France\t3\n");
  expect(run("name,b\n1,2\n", [set("A1", "x; y; z")]).text).toBe('"x; y; z",b\n1,2\n');
});

test("what a CSV file cannot hold is refused", () => {
  expect(refused("a\n", set("A1", "=1+1"))).toContain("no formulas");
  expect(refused("a\n", set("A1", "'=1+1"))).toContain("no formulas");
  expect(refused("a\n", set("A9", "x"))).toContain("no-cell");
  expect(refused("a\n", { do: "add-rows", sheet: "One", rows: [["x"]] })).toContain("no sheets");
  expect(refused("a\n", { do: "replace", old: "a", new: "b" })).toContain("`set-cells`");
});

test("its cells are read by the names they are changed by", () => {
  const cells = csvCells("a.csv", utf8("a,b\n\n,2\n"));
  expect(cells.rows).toEqual([1, 3]);
  expect(cells.filled(3)).toEqual([1]);
  expect(cells.text(3, 1)).toBe("2");
});
