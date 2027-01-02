// A file of SQL parted into its statements, and the names a statement uses.

import { expect, test } from "vitest";
import { inText, statementAt, statementsOf, withNames } from "../src/statements.js";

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
    [2, `select 'a;b' as "c;d"`, []],
    [5, `select $$ h; $x $$, $t$ i; $$ $t$, E'\\'; j', 'it''s; k'\n  from t`, []],
  ]);
  expect(parts(" -- nothing\n;;")).toEqual([]);
  // the comments after a statement are none of it, a long text at its end is
  expect(parts("select 1 -- a\n/* b */; select $$ x; $$ -- c")).toEqual([
    [1, "select 1", []],
    [2, "select $$ x; $$", []],
  ]);
  expect(parts("select 'open; ")).toEqual([[1, "select 'open; ", []]]);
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

test("the statement a cursor belongs to", () => {
  // `|` is the cursor
  const at = (text: string) => {
    const cursor = text.indexOf("|");
    return statementAt(statementsOf(text.replace("|", "")), cursor)?.sql;
  };
  expect(at("sel|ect 1;\nselect 2")).toBe("select 1");
  expect(at("select 1;|\nselect 2")).toBe("select 1");
  expect(at("select 1; -- on|e\nselect 2")).toBe("select 1");
  expect(at("select 1; |select 2")).toBe("select 2");
  // the gap is the statement's before it; a comment on a line of its own is of the one below it
  expect(at("select 1;\n|\n\n-- two\nselect 2")).toBe("select 1");
  expect(at("select 1;\n\n-- t|wo\n\nselect 2")).toBe("select 2");
  expect(at("select 1;\n/* two\n|\n; */\nselect 2")).toBe("select 2");
  expect(at("|\n-- one\nselect 1;\nselect 2")).toBe("select 1");
  expect(at("select 1;\nselect ';|' as a")).toBe("select ';' as a");
  expect(at("select 1;\n-- the e|nd")).toBe("select 1");
  expect(at("-- noth|ing")).toBeUndefined();
});

test("DuckDB's message names the line of the whole text", () => {
  expect(inText("Parser Error: no\n\nLINE 2: from t\n        ^", 9)).toBe(
    "Parser Error: no\n\nLINE 10: from t\n         ^",
  );
  expect(inText("It is stopped.", 3)).toBe("It is stopped.");
});
