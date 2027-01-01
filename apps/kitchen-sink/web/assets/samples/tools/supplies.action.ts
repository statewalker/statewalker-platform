import type { ScriptContext } from "@statewalker/fragment.scripts/api";

interface Supply {
  id?: number;
  item: string;
  room: string;
  amount: number | null;
  bought?: boolean;
}

/** Data action: forms of `supplies.sql` add a supply, or change one by its `id`. */
export default async (given: Supply, { sql }: ScriptContext) => {
  const { id, room, bought = false } = given;
  const item = given.item.trim();
  const amount = given.amount ?? 0;
  if (!item) throw new Error("Say what is needed");
  if (amount < 1) throw new Error(`How many of “${item}” are needed?`);
  if (id === undefined) {
    await sql`insert into supplies (item, room, amount, bought) values (${item}, ${room}, ${amount}, ${bought})`;
    return `${item}: added.`;
  }
  await sql`update supplies set item = ${item}, room = ${room}, amount = ${amount}, bought = ${bought} where id = ${id}`;
  return `${item}: changed.`;
};
