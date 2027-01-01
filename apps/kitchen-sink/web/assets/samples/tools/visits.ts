import type { ScriptContext } from "@statewalker/fragment.scripts/api";

/** Counts the visitors it is given (or two of its own), in the scripts' own database: try ["Carol"]. */
export default async (names: string[] | undefined, { sql }: ScriptContext) => {
  await sql("create table if not exists visits (id integer primary key, name, at)");
  for (const name of names ?? ["Alice", "Bob"])
    await sql`insert into visits (name, at) values (${name}, ${new Date()})`;
  return sql("select name, count(*) as times from visits group by name");
};
