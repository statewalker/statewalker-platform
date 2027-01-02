// The extractions' test application: the chain that reads the files, the jobs, SQL on the platform's
// own DuckDB, and a model with rules instead of a mind, in place of system.agents.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import {
  type AnyFragment,
  command,
  commandsOf,
  defineFragment,
  provide,
  type WorkerLoader,
  withServer,
} from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import sqlRuntime from "@statewalker/fragment.sql-tables";
import { QuerySql } from "@statewalker/fragment.sql-tables/api";
import { useDuckDb } from "@statewalker/fragment.sql-tables/engine";
import { nodeDuckDb } from "@statewalker/fragment.sql-tables/node";
import { server as sqlServer } from "@statewalker/fragment.sql-tables/server";
import {
  ID as AGENTS,
  GetMissingModel,
  Model,
  type ModelStep,
  type ModelStepOptions,
} from "@statewalker/system.agents/api";
import filesRuntime from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import * as api from "../src/api.js";
import { type Request, say } from "./model.js";

export const model = {
  ready: true,
  /** What was asked, in order. */
  asked: [] as Request[],
  /** Texts the provider refuses, those the model says nothing usable on, and why it answers nothing. */
  refused: "",
  dumb: "",
  broken: "",
  /** The definitions it proposes, in turn. */
  proposes: [] as object[],
  /** Whether a first page is of the kind that is asked for. */
  kinds: (_page: string) => true as boolean,
  gate: Promise.resolve(),
};
export const reset = () =>
  Object.assign(model, {
    ready: true,
    asked: [],
    refused: "",
    dumb: "",
    broken: "",
    proposes: [],
    kinds: () => true,
    gate: Promise.resolve(),
  });

/** A line "<name>: <value>" of a document answers the field of that name; "- <item> <amount>" is a
 * row of lines. */
function answer({ user, schema, name }: Request): unknown {
  if (name === "definition") return model.proposes.shift() ?? {};
  if (name === "kind") return { is: model.kinds(user) };
  if (name !== "tables") return {};
  const one = (field: string) => {
    const [line, value] = new RegExp(`^${field}: (.*)$`, "m").exec(user) ?? [];
    if (!line || !value) return say(null);
    return say(value === "yes" ? true : value === "no" ? false : value, line);
  };
  const tables = schema.properties as Record<
    string,
    { type?: string; items?: object; properties?: Record<string, unknown> }
  >;
  return Object.fromEntries(
    Object.entries(tables).map(([table, of]) =>
      of.items
        ? [
            table,
            [...user.matchAll(/^- (\w+) ([\d.]+)$/gm)].map(([line, item, amount]) => ({
              item: say(item, line),
              amount: say(amount, line),
            })),
          ]
        : [table, Object.fromEntries(Object.keys(of.properties ?? {}).map((f) => [f, one(f)]))],
    ),
  );
}

const CHOOSE = { label: "Choose a model", command: "test/choose" };
const agents = defineFragment({
  id: AGENTS,
  contributes: [
    command(GetMissingModel, async () =>
      model.ready ? {} : { missing: { why: "No model is chosen", actions: [CHOOSE] } },
    ),
    provide(Model, {
      level: "workspace",
      create: () => ({
        ready: async () => model.ready,
        async step({ messages, tools }: ModelStep, options?: ModelStepOptions) {
          const said = (role: string) => messages.find((m) => m.role === role)?.text ?? "";
          const request: Request = {
            name: tools?.[0]?.name ?? "",
            system: said("system"),
            user: said("user"),
            schema: tools?.[0]?.input as Request["schema"],
            options,
          };
          await model.gate;
          if (model.broken) throw new Error(model.broken);
          if (model.refused && request.user.includes(model.refused))
            throw new Error("400: the text is refused");
          model.asked.push(request);
          const used = { input: 100, output: 10, cached: 0, requests: 1 };
          const its = { used, model: options?.use === "fast" ? "small-1" : "large-1" };
          if (model.dumb && request.user.includes(model.dumb)) return { text: "No", ...its };
          return { toolCalls: [{ name: request.name, args: answer(request) }], ...its };
        },
      }),
    }),
  ],
});

const fragments = [
  l10n,
  workbench,
  withServer(filesRuntime, filesServer),
  withServer(buildRuntime, buildServer),
  jobs,
  agents,
  withServer(sqlRuntime, sqlServer),
  await fragmentPackage(new URL("..", import.meta.url)),
];
export const withEngine = () => useDuckDb(async () => nodeDuckDb());

export const N = "resource://notes";
export const D = `${N}/bills.extraction.json`;
export const BILLS = {
  title: "Bills",
  files: ["notes/in/**", "!notes/in/old"],
  tables: {
    bills: {
      fields: [
        { name: "supplier", type: "text" },
        { name: "total", type: "decimal" },
        { name: "issued", type: "date" },
        { name: "paid", type: "boolean" },
        { name: "note", type: "text" },
      ],
    },
    lines: {
      each: "one line of the bill",
      fields: [
        { name: "item", type: "text" },
        { name: "amount", type: "decimal" },
      ],
    },
  },
};
const FILES = {
  "in/a.md":
    "# Bill\n\nsupplier: Acme\ntotal: 90071992547409.93\nissued: 2026-02-03\npaid: yes\n\n- nails 3.50\n- rope 12\n",
  "in/b.md": "# Bill\n\nsupplier: Bolt\ntotal: 20\n\n- glue 20\n",
  "in/old/c.md": "supplier: Old\ntotal: 1\n",
  "other.md": "supplier: Other\ntotal: 2\n",
};

export async function start(
  definition: object = BILLS,
  files: Record<string, string> = FILES,
  { more = [], loader }: { more?: readonly AnyFragment[]; loader?: WorkerLoader } = {},
) {
  const app = await testApplication([...fragments, ...more], {
    owner: "alice",
    ...(loader ? { bindings: { loader } } : {}),
  });
  const c = commandsOf(app, api);
  const write = (path: string, text: string) => app.run(WriteFile, { uri: `${N}/${path}`, text });
  for (const [path, text] of Object.entries(files)) await write(path, text);
  const define = (next: object) => write("bills.extraction.json", JSON.stringify(next));
  await define(definition);
  const ended = async (job: string) => {
    const end = Date.now() + 30_000;
    for (;;) {
      const now = await app.run(GetJob, { job });
      if (now.ended !== undefined) return now;
      if (Date.now() > end) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  /** Fills the tables, and answers how the job ended. */
  const fill = async () => ended((await c.run({ definition: D })).job);
  /** What the platform's DuckDB answers over the tables. */
  const sql = async (query: string) =>
    (await app.run(QuerySql, { files: [`${N}/bills/bills.database.json`], sql: query })).rows;
  return { app, c, write, define, ended, fill, sql };
}
