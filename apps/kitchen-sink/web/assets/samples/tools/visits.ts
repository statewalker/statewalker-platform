import type { ScriptContext } from "@statewalker/fragment.scripts/api";

/** Counts the visitors it is given, in the scripts' own database: try ["Alice", "Bob"]. */
export default async (names: string[], { sql }: ScriptContext) => {
  await sql("create table if not exists visits (id integer primary key, name, at)");
  for (const name of names)
    await sql`insert into visits (name, at) values (${name}, ${new Date()})`;
  return sql("select name, count(*) as times from visits group by name");
};
