// The projects of notebooks to start from (statewalker/statewalker-root#1168): a dashboard, whose
// data a script of the project makes, and a report. Neither needs a key or another server's data.

import type { ProjectTemplateSpec } from "@statewalker/fragment.build/api";
import { ID } from "./api.js";

/** The nature of the scripts' fragment, which makes the dashboard's data. */
const SCRIPTS = "org.statewalker.scripts";

const manifest = (value: object) => `${JSON.stringify(value, null, 2)}\n`;

const ORDERS = `month,product,orders,revenue
2026-01-01,Tea,120,960
2026-01-01,Coffee,210,2310
2026-01-01,Cocoa,95,855
2026-02-01,Tea,132,1056
2026-02-01,Coffee,198,2178
2026-02-01,Cocoa,88,792
2026-03-01,Tea,141,1128
2026-03-01,Coffee,224,2464
2026-03-01,Cocoa,61,549
2026-04-01,Tea,150,1200
2026-04-01,Coffee,231,2541
2026-04-01,Cocoa,44,396
2026-05-01,Tea,163,1304
2026-05-01,Coffee,240,2640
2026-05-01,Cocoa,30,270
2026-06-01,Tea,171,1368
2026-06-01,Coffee,252,2772
2026-06-01,Cocoa,22,198
`;

const dashboard: ProjectTemplateSpec = {
  id: `${ID}/dashboard`,
  title: "Dashboard",
  description: "charts of data that a script prepares",
  order: 10,
  natures: [ID, SCRIPTS],
  open: "index.md",
  files: (name) => ({
    ".project/manifest.json": manifest({
      name,
      natures: [ID, SCRIPTS],
      builders: [{ id: ID, title: name, pages: ["index.md", "about.md"] }],
      scripts: { triggers: [{ file: "data/sales.json.ts", on: "schedule", every: "1 hour" }] },
    }),
    "data/orders.csv": ORDERS,
    "data/sales.json.ts": `// Makes data/sales.json, which the page reads. It runs when a page asks for data that is not there
// or that older code made, when you run it, and by its schedule once you start it. Read a database
// or a web service here instead of the file.
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (_: unknown, { files }: ScriptContext) => {
  const text = (await (await files.read("data/orders.csv"))?.text()) ?? "";
  const [, ...lines] = text.trim().split("\\n");
  const sales = lines.map((line) => {
    const [month, product, orders, revenue] = line.split(",");
    return { month, product, orders: Number(orders), revenue: Number(revenue) };
  });
  return { made: new Date().toISOString(), sales };
};
`,
    "index.md": `# Sales

\`\`\`js
const { made, sales } = await FileAttachment("data/sales.json").json();
const products = [...new Set(sales.map((d) => d.product))];
\`\`\`

\`\`\`js
const product = view(Inputs.select(["All", ...products], { label: "Product" }));
\`\`\`

\`\`\`js
const chosen = sales
  .filter((d) => product === "All" || d.product === product)
  .map((d) => ({ ...d, month: new Date(d.month) }));
\`\`\`

**\${d3.sum(chosen, (d) => d.orders).toLocaleString("en")}** orders brought
**€ \${d3.sum(chosen, (d) => d.revenue).toLocaleString("en")}**.

## Revenue by month

\`\`\`js
Plot.plot({
  width,
  height: 280,
  color: { legend: true, domain: products },
  y: { grid: true, label: "Revenue, €" },
  marks: [
    Plot.rectY(chosen, { x: "month", y: "revenue", fill: "product", interval: "month", tip: true }),
    Plot.ruleY([0]),
  ],
})
\`\`\`

## Every line

\`\`\`js
Inputs.table(chosen)
\`\`\`

Made on \${new Date(made).toLocaleString("en")} by \`data/sales.json.ts\`.
`,
    "about.md": `# About this data

The figures are in \`data/orders.csv\`, one line for each month and product. The script
\`data/sales.json.ts\` makes of them the file that the [dashboard](index.md) reads.
`,
  }),
};

const report: ProjectTemplateSpec = {
  id: `${ID}/report`,
  title: "Report",
  description: "a text with its figures and tables computed",
  order: 20,
  natures: [ID],
  open: "index.md",
  files: (name) => ({
    ".project/manifest.json": manifest({
      name,
      natures: [ID],
      builders: [{ id: ID, title: name }],
    }),
    "data/readings.csv": `day,indoor,outdoor
2026-03-02,19.8,6.1
2026-03-03,20.1,7.4
2026-03-04,20.4,9.0
2026-03-05,19.6,5.2
2026-03-06,20.9,11.3
2026-03-07,21.2,12.8
2026-03-08,20.7,10.1
`,
    "lib/stats.ts": `/** The mean of \`values\`, 0 for none. */
export const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
`,
    "index.md": `# A week of temperatures

\`\`\`js
import { mean } from "./lib/stats.ts";
const readings = await FileAttachment("data/readings.csv").csv({ typed: true });
const indoor = mean(readings.map((d) => d.indoor));
const outdoor = mean(readings.map((d) => d.outdoor));
\`\`\`

## Summary

Over \${readings.length} days it was \${indoor.toFixed(1)} °C inside and \${outdoor.toFixed(1)} °C
outside on average: a difference of \${(indoor - outdoor).toFixed(1)} °C. The numbers in this text are
computed: change \`data/readings.csv\` and they follow.

## Day by day

\`\`\`js
Plot.plot({
  width,
  height: 260,
  y: { grid: true, label: "°C" },
  marks: [
    Plot.lineY(readings, { x: "day", y: "indoor", stroke: "#c2410c", tip: true }),
    Plot.lineY(readings, { x: "day", y: "outdoor", stroke: "#1d4ed8", tip: true }),
    Plot.text(readings, Plot.selectLast({ x: "day", y: "indoor", text: ["inside"], dy: -10 })),
    Plot.text(readings, Plot.selectLast({ x: "day", y: "outdoor", text: ["outside"], dy: -10 })),
  ],
})
\`\`\`

## The readings

\`\`\`js
Inputs.table(readings)
\`\`\`
`,
  }),
};

export const TEMPLATES = [dashboard, report];
