// What a statement may name and do, told from its text alone.

import { expect, test } from "vitest";
import { checked } from "../src/statements.js";

test.each([
  ["select 1", 1, true],
  ["-- a note\nselect replace(a, 'x', 'y') from t; ;", 1, true],
  ["with a as (select 1) select * from a", 1, true],
  ["with a as (select 1) insert into t select * from a", 1, false],
  ["insert into t values ('a;b'); select ';'", 2, false],
  [
    "create trigger x after insert on t begin update t set a = 1; delete from u; end; select 1",
    2,
    false,
  ],
  ["create temp table a (b)", 1, false],
  ["insert into t values ('it''s; kept')", 1, false],
  ["", 0, true],
])("%s: %i statements, reads: %s", (sql, count, reads) => {
  const { statements, reads: only } = checked(sql);
  expect(statements).toHaveLength(count);
  expect(only).toBe(reads);
});

test.each([
  "select * from kv",
  'select * from "KV"',
  "select * from [_job_log]",
  "select * from main . `_cf_KV`",
  "delete from fs_blobs_files",
  "create virtual table f using fts5(a, content='kv')",
  "select * /* */ from/**/_jobs",
])("%s: a name of the platform's own", (sql) => {
  expect(() => checked(sql)).toThrow(/platform's own/);
});

test.each([
  "begin",
  "commit",
  "attach 'a' as b",
  "vacuum",
  "savepoint a",
  "pragma writable_schema = 1",
])("%s is not for a script", (sql) => {
  expect(() => checked(sql)).toThrow(/not for a script/);
});

test.each([
  ["with recursive c(x) as (select 1 union all select x + 1 from c) select x from c", true],
  // the word may be left out
  ['with "c" (x) as not materialized (select 1 union all select x + 1 from C) select 1', true],
  ["with a as (select 1), b as (select * from a) select * from b, a", false],
  ["select count(*) as n from (select 1)", false],
])("%s: recursive, %s", (sql, is) => {
  expect(checked(sql).recursive).toBe(is);
});

test("a quote that is not closed is told", () => {
  expect(() => checked("select 'a")).toThrow(/not closed/);
});
