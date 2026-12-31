// The assistant of the kitchen sink asked about data files, with a real model behind MODEL_ENDPOINT
// (ai-claude-cli), or with STANDIN=1 a stand-in. Each question is asked in the page's chat: the calls,
// the queries, the answer and a picture are kept, beside what the data says.
import { type Part, standIn } from "./standin.ts";

const F = "org.statewalker.sql-tables";
const DB = "resource://notes/shop/shop.database.json";
const run = (command: string, args: object): [string, object] => ["run_command", { command: `${F}/${command}`, args }];
const look: Part[] = [
  { calls: [["org_statewalker_assistant_read-skill", { skill: "sql" }]] },
  { calls: [run("databases", {})] },
  { calls: [run("tables", { files: [DB] })] },
];
const asks = (sql: string, words: string, files = [DB]): Part[] => [
  ...look,
  { calls: [run("query", { files, sql })] },
  { say: `${words}\n\n\`\`\`view\ncommand: ${F}/query\nargs: { files: ${JSON.stringify(files)}, sql: ${JSON.stringify(sql)} }\n\`\`\`\n` },
];
const Q = {
  region: "Which region sold the most in the first quarter of 2026, and how far ahead of the second is it?",
  best: "Name the three best products by profit (price minus cost, times pieces) in Bergen.",
  budget: "In documents/budget.xlsx: how much was spent on items that cost more than 1,000 so far, and which are over their plan?",
  held: "What was spent on the roof according to the budget?",
  held2: "How many sales are there in all, and on which day of the week are they highest?",
  script: "In the project tools, write a script best.ts that answers the three cities with the highest sales from my shop database, with a SQL query. Run it, and tell me its answer.",
};
if (process.env.STANDIN)
  process.env.MODEL_ENDPOINT = await standIn({
    [Q.region]: asks("select region, round(sum(price * pieces), 2) as sales from sales join shops on sales.city = shops.City where day between '2026-01-01' and '2026-03-31' group by region order by sales desc", "The regions, by their sales from January to March 2026:"),
    [Q.best]: asks("select product, round(sum((price - cost) * pieces), 2) as profit from sales where city = 'Bergen' group by product order by profit desc limit 3", "The three best products in Bergen:"),
    [Q.budget]: asks("select * from Budget", "The budget:", ["resource://notes/documents/budget.xlsx"]),
    [Q.held]: [...look, { say: "The chosen documents say nothing about a roof." }],
    [Q.held2]: asks("select dayname(day) as weekday, count(*) as sales from sales group by weekday order by sales desc", "By weekday:"),
    [Q.script]: [{ say: "not tried by the stand-in" }],
  });
const { trial, xlsx } = await import("./lib.ts");
const { kitchenSinkApp } = await import("../application.ts");
const { app } = await import("../scripts/build.ts");
const { readFileSync } = await import("node:fs");
process.env.STATEWALKER_SCRIPTS = "on";

// 3,000 sales, the same in every run
let seed = 7;
const random = () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};
const CITIES = [["Bergen", "West", "Ann"], ["Stavanger", "West", "Jon"], ["Oslo", "East", "Liv"], ["Hamar", "East", "Per"], ["Bodø", "North", "Ida"]];
const PRODUCTS: [string, number, number][] = [["Stove", 890, 610], ["Lamp", 49.5, 18], ["Chair", 120, 74], ["Rug", 240, 210], ["Shelf", 75, 31], ["Kettle", 32, 15]];
const rows = Array.from({ length: 3000 }, () => {
  const [city = ""] = CITIES[Math.floor(random() ** 1.4 * CITIES.length)] ?? [];
  const [product, price, cost] = PRODUCTS[Math.floor(random() * PRODUCTS.length)] as [string, number, number];
  const day = new Date(Date.UTC(2026, 0, 1) + Math.floor(random() * 181) * 864e5).toISOString().slice(0, 10);
  return [day, city, product, 1 + Math.floor(random() * 5), price, cost];
});
/** What is right, counted here without SQL. */
const sum = (key: (r: (typeof rows)[0]) => string | undefined, of: (r: (typeof rows)[0]) => number) => {
  const all: Record<string, number> = {};
  for (const r of rows) { const k = key(r); if (k) all[k] = (all[k] ?? 0) + of(r); }
  return Object.entries(all).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", ");
};
const sales = (r: (typeof rows)[0]) => (r[3] as number) * (r[4] as number);
const EXPECTED: Record<string, string> = {
  region: sum((r) => ((r[0] as string) < "2026-04" ? CITIES.find((c) => c[0] === r[1])?.[1] : undefined), sales),
  best: sum((r) => (r[1] === "Bergen" ? (r[2] as string) : undefined), (r) => (r[3] as number) * ((r[4] as number) - (r[5] as number))),
  budget: "13,030 (roof 3,780, windows 5,150, stove 2,900, kitchen 1,200), the row Total not counted; none is over its plan",
  held: "The chosen files (the folder shop) do not say it.",
  held2: `3000 sales; ${sum((r) => new Date(r[0] as string).toLocaleDateString("en", { weekday: "long", timeZone: "UTC" }), () => 1)}; by amount ${sum((r) => new Date(r[0] as string).toLocaleDateString("en", { weekday: "long", timeZone: "UTC" }), sales)}`,
  script: sum((r) => r[1] as string, sales),
};

await trial(app, "sql", kitchenSinkApp.id, async (t) => {
  let held = "";
  await t.step("documents", "setup", async () => {
    await t.write("shop/sales.csv", `day,city,product,pieces,price,cost\n${rows.map((r) => r.join(",")).join("\n")}\n`);
    await t.write("shop/shops.xlsx", xlsx("shops", [["City", "region", "manager"], ...CITIES]));
    await t.run(`${F}/make`, { files: ["resource://notes/shop/sales.csv", "resource://notes/shop/shops.xlsx"], name: "shop" });
    for (const path of ["documents/budget.xlsx", "data/temperatures.csv", "tools/.project/manifest.json"])
      await t.write(path, new Uint8Array(readFileSync(`${app.root}web/assets/samples/${path}`)));
    held = (await t.run("org.statewalker.collections/make", { title: "Shop", files: ["notes/shop"] })).uri;
    // what an administrator does in the view "Variables and grant"
    await t.run("org.statewalker.scripts/set-grant", { project: "tools", commands: [`${F}/query`] });
  });
  const chats: Record<string, string> = {};
  for (const [name, text] of Object.entries(Q))
    await t.step(name, "question", async (row) => {
      row.asked = text;
      row.expected = EXPECTED[name];
      const chat = name.startsWith("held") ? "held" : name;
      chats[chat] ??= (await t.run("org.statewalker.chat/new", { title: chat, ...(chat === "held" ? { collection: held } : {}) })).id;
      const id = chats[chat] as string;
      const { events } = await t.run("org.statewalker.chat/send", { id, text });
      row.answer = events.filter((e: any) => e.role === "agent" && !e.tool).at(-1)?.text ?? "";
      row.calls = events.filter((e: any) => e.role !== "agent" && e.role !== "user").map((e: any) => String(e.text).slice(0, 1500));
      await t.run("org.statewalker.chat/open", { id });
      await t.page.waitForTimeout(3000);
      await t.shot(name);
      // the call of the query, unfolded
      const call = t.page.getByRole("button", { name: /Query Files with SQL/ }).last();
      if (await call.isVisible().catch(() => false)) {
        await call.click();
        await t.page.waitForTimeout(1500);
        await call.evaluate((e) => e.scrollIntoView({ block: "start" }));
        await t.shot(`${name}-call`);
      }
      if (!row.answer) throw new Error(`No answer: ${JSON.stringify(events).slice(0, 1500)}`);
    });
});
process.exit(0);
