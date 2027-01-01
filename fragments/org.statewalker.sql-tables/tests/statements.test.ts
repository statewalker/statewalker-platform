// A file of SQL parted into its statements, and the names a statement uses.

import { expect, test } from "vitest";
import { statementsOf, withNames } from "../src/statements.js";

const parts = (text: string) => statementsOf(text).map((s) => [s.line, s.sql, s.names]);

test("statements end with a semicolon that stands in no text, name or comment", () => {
  expect(
    parts(`-- a page; of two
select 'a;b' as "c;d" /* e; /* f; */ g; */;

/* only this */ ;
select $$ h; $x $$, $t$ i; $$ $t$, E'\\'; j', 'it''s; k'
  from t -- the end;
`),
  ).toEqual([
    [2, `select 'a;b' as "c;d" /* e; /* f; */ g; */`, []],
    [5, `select $$ h; $x $$, $t$ i; $$ $t$, E'\\'; j', 'it''s; k'\n  from t -- the end;`, []],
  ]);
  expect(parts(" -- nothing\n;;")).toEqual([]);
  expect(parts("select 'open; ")).toEqual([[1, "select 'open;", []]]);
});

test("the names a statement uses, each once", () => {
  const [first, second] = statementsOf(
    `from t where a = $room and b = $Room and c$d = '$no' and "$no" = 1 -- $no
     and e in ($year, $a, $1); select 1`,
  );
  expect(first?.names).toEqual(["room", "year", "a"]);
  expect(second?.names).toEqual([]);
});

test("a name written otherwise, where it is one", () => {
  const as = (name: string) => (name === "day" ? "($day::date)" : undefined);
  const sql = "select '$day', $$ $day $$, $day /* $day */ where $room = 1 or d >= $day -- $day";
  expect(withNames(sql, as)).toBe(
    "select '$day', $$ $day $$, ($day::date) /* $day */ where $room = 1 or d >= ($day::date) -- $day",
  );
});
