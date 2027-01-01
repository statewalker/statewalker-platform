import type { ScriptContext } from "@statewalker/fragment.scripts/api";

/** A data loader: the supplies that the scripts keep, as a table of the page `supplies.sql`. */
export default async (_: unknown, { sql }: ScriptContext) => {
  await sql(
    "create table if not exists supplies (id integer primary key, item, room, amount integer, bought integer)",
  );
  const [{ count }] = (await sql("select count(*) as count from supplies")) as [{ count: number }];
  if (!count)
    await sql.batch(
      FIRST.map(([item, room, amount]) => [
        "insert into supplies (item, room, amount, bought) values (?, ?, ?, 0)",
        item,
        room,
        amount,
      ]),
    );
  const rows = await sql("select id, item, room, amount, bought from supplies order by id");
  return [
    "id,item,room,amount,bought",
    ...rows.map((row) => Object.values(row).map(cell).join(",")),
  ].join("\n");
};

const cell = (value: unknown) =>
  typeof value === "number" ? value : `"${String(value ?? "").replaceAll('"', '""')}"`;

const FIRST = [
  ["Roof tiles", "Roof", 240],
  ["Roof nails", "Roof", 500],
  ["Gutter", "Roof", 6],
  ["Oak boards", "Kitchen", 32],
  ["Wood oil", "Kitchen", 2],
  ["Door hinges", "Kitchen", 8],
  ["Stove pipe", "Living room", 3],
  ["Fire bricks", "Living room", 40],
  ["Window putty", "Living room", 4],
  ["Curtain rail", "Bedroom", 2],
  ["Wall hooks", "Bedroom", 12],
  ["Lamp oil", "Bedroom", 5],
];
