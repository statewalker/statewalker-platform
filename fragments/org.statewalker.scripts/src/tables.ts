// The tables of a project's runs and their logs, in its instance of the server part.

interface Sql {
  exec(sql: string): { toArray(): Record<string, unknown>[] };
}

/** The columns the first version of `runs` did not have. */
const LATER = [
  ["scheduled", "integer not null default 0"],
  ["request", "text"],
  ["agent", "text"],
];

/** Makes them where they are not there yet, and brings those of an earlier version up to date. */
export function makeTables(sql: Sql): void {
  sql.exec(
    "create table if not exists runs (id text primary key, file text not null, version text not null, state text not null, started integer not null, ended integer, by text, input text, answer text, error text, dropped integer not null default 0)",
  );
  const columns = sql.exec("pragma table_info(runs)").toArray();
  for (const [name, type] of LATER)
    if (!columns.some((c) => c.name === name))
      sql.exec(`alter table runs add column ${name} ${type}`);
  sql.exec("create index if not exists runs_started on runs (started)");
  sql.exec(
    "create table if not exists log (run text not null, n integer not null, at integer not null, level text not null, text text not null, primary key (run, n))",
  );
}
