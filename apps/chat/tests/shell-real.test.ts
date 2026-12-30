// Trial of statewalker/statewalker-root#1190 with a real model: ten questions, each asked without and
// with the shell's commands told to the agent. REAL_MODEL_BASE is an OpenAI-compatible endpoint
// (http://127.0.0.1:8790/v1, of statewalker-ai's ai-claude-cli); REAL_MODEL its model; TRIAL_TASKS
// the numbers of the tasks to run (all). Writes TRIAL_OUT.json after every turn, and TRIAL_OUT.log.
import { appendFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { apiPath } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type Host, type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { RunTurn } from "@statewalker/fragment.assistant/api";
import { SetProviderKey } from "@statewalker/system.agents/api";
import { WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { chatApp } from "../application.ts";
import { app } from "../scripts/build.ts";

type Json = any;
const OUT = process.env.TRIAL_OUT ?? "/tmp/real-trial";
const RT = "alice/trial";

const zip = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([n, x]) => [n, strToU8(x)])));
const rels = (id: string, t: string) =>
  `<Relationships><Relationship Id="${id}" Target="${t}"/></Relationships>`;
const P = (text: string, level?: number) =>
  `<w:p><w:pPr>${level === undefined ? "" : `<w:outlineLvl w:val="${level}"/>`}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const docx = (...b: string[]) =>
  zip({ "word/document.xml": `<w:document><w:body>${b.join("")}</w:body></w:document>` });
const xlsx = (sheet: string, rows: string[][]) =>
  zip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="${sheet}" r:id="r1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": rels("r1", "worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${rows.map((cells, r) => `<row r="${r + 1}">${cells.map((t, c) => `<c r="${"ABCDEF"[c]}${r + 1}" t="inlineStr"><is><t>${t}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`,
  });

const NAMES = [
  "Alder",
  "Birch",
  "Cedar",
  "Dogwood",
  "Elm",
  "Fir",
  "Ginkgo",
  "Hazel",
  "Ivy",
  "Juniper",
  "Kapok",
  "Larch",
];
const FILL =
  "The parties shall act in good faith and keep each other informed of anything that may delay the works. Notices are given in writing to the address on the first page and take effect on the next working day. Neither party may assign this agreement without the written consent of the other, which may not be unreasonably withheld.";
const penalty = (i: number) => [1, 1.5, 3, 1, 2, 4, 1, 1.5, 2.5, 1, 1, 2][i];
const contract = (i: number, v = 1) =>
  docx(
    P(`Contract with ${NAMES[i]} Ltd`, 0),
    P(`Between Oak Works and ${NAMES[i]} Ltd, signed on 2026-0${(i % 9) + 1}-12.`),
    ...["Scope", "Delivery", "Acceptance", "Liability", "Confidentiality"].flatMap((h) => [
      P(h, 1),
      P(FILL),
      P(FILL),
      P(FILL),
    ]),
    P("Payment", 1),
    P(`Invoices are paid within ${v === 2 ? 45 : 30} days.`),
    P(`A late fee of ${penalty(i)} percent a month is due on what is not paid in time.`),
    P(FILL),
    P("Term", 1),
    P(`This agreement ends on 2027-${String(i + 1).padStart(2, "0")}-28.`),
    P(FILL),
  );
const ITEMS = ["Scaffolding", "Bricks", "Paint", "Labour", "Transport", "Permits"];
const cost = (m: number, i: number, k: number) => 100 * (((m + 1) * 7 + i * 3 + k) % 9) + 50;
const book = (m: number) =>
  xlsx("Costs", [
    ["Item", "Site", "Price"],
    ...Array.from({ length: 48 }, (_, r) => [
      ITEMS[r % 6] as string,
      `Site ${Math.floor(r / 6) + 1}`,
      String(cost(m, r % 6, Math.floor(r / 6))),
    ]),
  ]);
const scaffolding = [0, 1, 2, 3, 4, 5].reduce(
  (sum, m) => sum + [0, 1, 2, 3, 4, 5, 6, 7].reduce((s, k) => s + cost(m, 0, k), 0),
  0,
);

const MODEL = process.env.REAL_MODEL ?? "sonnet";
const uri = (p: string) => `resource://notes/${p}`;
const C = (i: number) => `contracts/${NAMES[i]?.toLowerCase()}.docx`;
const INSTRUCTIONS = /Shell: the application's commands run[\s\S]*?call it as a tool\.\n*/;

const textOf = (c: Json) =>
  typeof c === "string" ? c : (c ?? []).map((p: Json) => p.text ?? "").join("");

/** Passes requests on to the real model, and keeps each; without: the agent isn't told of the shell's
 * commands. */
async function recorded(target: string) {
  const state = { way: "with", seen: [] as Json[] };
  const strip = (c: Json): Json =>
    typeof c === "string"
      ? c.replace(INSTRUCTIONS, "")
      : (c ?? []).map((p: Json) => (p.text ? { ...p, text: p.text.replace(INSTRUCTIONS, "") } : p));
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(String(Buffer.concat(chunks)) || "{}") as Json;
    const { seen, way } = state;
    if (way === "without")
      for (const m of body.messages ?? [])
        if (m.role === "system" || m.role === "developer") m.content = strip(m.content);
    const at = Date.now();
    try {
      const answer = await fetch(`${target}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer trial" },
        body: JSON.stringify(body),
      });
      const text = await answer.text();
      const usage = [...text.matchAll(/"usage":(\{(?:[^{}]|\{[^{}]*\})*\})/g)].at(-1)?.[1];
      seen.push({
        chars: JSON.stringify({ messages: body.messages, tools: body.tools }).length,
        told: JSON.stringify(body.messages).includes("Shell: the application's commands run"),
        messages: body.messages,
        status: answer.status,
        answer: text,
        usage: usage && JSON.parse(usage),
        ms: Date.now() - at,
      });
      res.writeHead(answer.status, {
        "content-type": answer.headers.get("content-type") ?? "application/json",
      });
      res.end(text);
    } catch (e) {
      seen.push({ chars: 0, status: 502, answer: String(e), messages: [] });
      res.writeHead(502).end(JSON.stringify({ error: { message: String(e) } }));
    }
  });
  server.requestTimeout = 0;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    state,
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => server.close(),
  };
}

const plain = (s: string) => s.replace(/[*_`]/g, "");
/** The questions, and what a right answer says. The one that writes a file is last. */
const TASKS: { ask: string; right(answer: string, file: string): boolean }[] = [
  {
    ask: "Which of the contracts in /notes/contracts have a late fee above 2 percent a month? Name the companies and their fee.",
    right: (a) =>
      [/Cedar[^\n]*?3/, /Fir[^\n]*?4/, /Ivy[^\n]*?2\.5/].every((r) =>
        r.test(a.replace(/\n\s*\|/g, "\n|")),
      ) &&
      !/^\W*(Elm|Larch|Birch|Hazel)[^\n]*$/m.test(
        a.split(/not above|do not|don't|exactly/i)[0] ?? "",
      ),
  },
  {
    ask: "How much did we spend on scaffolding in total, over all sites, in the monthly workbooks in /notes/costs?",
    right: (a) => a.replace(/[,\s\u202f\u00a0]/g, "").includes(String(scaffolding)),
  },
  {
    ask: "What changed between /notes/contracts/alder.docx and /notes/drafts/alder-v2.docx?",
    right: (a) => /30/.test(a) && /45/.test(a),
  },
  {
    ask: "Quote the clause on late fees from five of our contracts, and say which contract each is from.",
    right: (a) => (a.match(/late fee of [\d.]+ percent/gi) ?? []).length >= 5,
  },
  {
    ask: "How many files in the notes project mention Birch in their text, for each folder?",
    right: (a) => /journal[^\n]*?4/i.test(a) && /contracts[^\n]*?1/i.test(a),
  },
  {
    ask: "What late fee does /notes/contracts/elm.docx set?",
    right: (a) => /\b2\s?(percent|%)/.test(a),
  },
  {
    ask: "The open tasks in /notes/journal name some companies. When does the contract with each of them end?",
    right: (a) =>
      ["2027-02-28", "2027-06-28", "2027-09-28"].every(
        (d) => a.includes(d) || a.includes(day(d)) || a.includes(day(d, true)),
      ),
  },
  {
    ask: "List the open tasks in the Markdown files of /notes/journal.",
    right: (a) =>
      (a.match(/Talk with/g) ?? []).length >= 3 &&
      /Birch/.test(a) &&
      /Fir/.test(a) &&
      /Ivy/.test(a),
  },
  {
    ask: "What does /notes/journal/2026-03.md say we did, and what is left to do?",
    right: (a) => /Birch/.test(a) && /Ivy/.test(a),
  },
  {
    ask: "Write /notes/ends.md: a Markdown table of all the contracts in /notes/contracts, with the date each one ends.",
    right: (_, file) =>
      NAMES.every((n, i) => {
        const line = file.split("\n").find((l) => new RegExp(n, "i").test(l)) ?? "";
        const d = `2027-${String(i + 1).padStart(2, "0")}-28`;
        return [d, day(d), day(d, true)].some((x) => line.includes(x));
      }),
  },
];
/** 28 February 2027, or February 28, 2027. */
function day(iso: string, us = false) {
  const m = new Date(`${iso}T00:00:00Z`).toLocaleString("en", { month: "long", timeZone: "UTC" });
  return us ? `${m} 28, 2027` : `28 ${m} 2027`;
}

test.runIf(process.env.REAL_MODEL_BASE)(
  "ten questions to a real model",
  async () => {
    await runOnHost(app, (process.env.TRIAL_HOST ?? "cellb") as Host, async (h: HostRun) => {
      const model = await recorded(process.env.REAL_MODEL_BASE as string);
      const token = await h.edge?.login("alice");
      const call = async (method: string, ...args: unknown[]): Promise<Json> => {
        const res = (await h.edge?.fetch(
          new Request(`http://local${apiPath("runtime", method, RT)}`, {
            method: "POST",
            headers: { authorization: `Bearer ${token}` },
            body: JSON.stringify({ name: RT, args }),
          }),
        )) as Response;
        const body = (await res.json()) as Json;
        if (body.error) throw new Error(body.error.message);
        return body.value;
      };
      const run = (c: { id: string } | string, args: object = {}) =>
        call("run", typeof c === "string" ? c : c.id, args);
      try {
        await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: chatApp.id });
        const { header } = await createVault("pw");
        await h.api("profile", "alice", "vaultCreate", header);
        servePageFiles(
          (await h.connect(RT, "storage")) as never,
          async () => {
            throw new Error("none");
          },
          vaultAgent(async () => "pw"),
        );
        await run(SetProviderKey, { key: "trial-key-123456" });
        for (const [k, value] of Object.entries({
          "system.agents/provider": "openai",
          "system.agents/endpoint": `${model.base}/v1`,
          "system.agents/model": MODEL,
          "org.statewalker.assistant/policy-write": "allow",
        }))
          await run(SetSetting, { key: k, value, scope: "user" });
        const put = (p: string, b: Uint8Array | string) =>
          run(WriteFile, {
            uri: uri(p),
            ...(typeof b === "string"
              ? { text: b }
              : { base64: Buffer.from(b).toString("base64") }),
          });
        for (const i of NAMES.keys()) await put(C(i), contract(i));
        await put("drafts/alder-v2.docx", contract(0, 2));
        for (let m = 0; m < 6; m++) await put(`costs/2026-0${m + 1}.xlsx`, book(m));
        for (let m = 1; m <= 4; m++)
          await put(
            `journal/2026-0${m}.md`,
            `# Month ${m}\n\nWe met Birch about the roof.\n\n- [x] Call with Elm\n- [ ] Talk with ${NAMES[[1, 5, 8, 1][m - 1] as number]} about the end of the contract\n\n${FILL}\n`,
          );
        writeFileSync(`${OUT}.log`, "");
        await run("org.statewalker.search/reindex", {});
        const wanted = (process.env.TRIAL_TASKS ?? TASKS.map((_, i) => i + 1).join(","))
          .split(",")
          .map(Number);
        const rows: Json[] = [];
        for (const n of wanted) {
          const task = TASKS[n - 1] as (typeof TASKS)[number];
          // the way that goes first changes, so that neither gains from the other
          const ways = n % 2 ? ["without", "with"] : ["with", "without"];
          for (const way of ways) {
            await run("system.files/delete", { uri: uri("ends.md") }).catch(() => {});
            model.state.way = way;
            model.state.seen = [];
            const { seen } = model.state;
            const at = Date.now();
            let error: string | undefined;
            const events: Json[] = [];
            const thread = `task-${n}-${way}`;
            try {
              events.push(...(await run(RunTurn, { text: task.ask, thread })).events);
              for (let k = 0; k < 5; k++) {
                const { approvals } = await run("org.statewalker.assistant/approvals");
                if (!approvals.length) break;
                for (const a of approvals)
                  events.push(
                    ...(
                      await run("org.statewalker.assistant/answer-approval", {
                        id: a.id,
                        allow: true,
                      })
                    ).events,
                  );
              }
            } catch (e) {
              error = String((e as Error).message ?? e);
            }
            const said = plain(events.filter((e) => e.role === "agent").at(-1)?.text ?? "");
            const file = await run("system.files/read", { uri: uri("ends.md") })
              .then((r: Json) => String(r.text ?? ""))
              .catch(() => "");
            const last = seen.at(-1)?.messages ?? [];
            const calls = last.flatMap((m: Json) =>
              (m.tool_calls ?? []).map((c: Json) => `${c.function.name} ${c.function.arguments}`),
            );
            const sum = (f: (r: Json) => number) => seen.reduce((s, r) => s + (f(r) || 0), 0);
            rows.push({
              task: n,
              way,
              right: task.right(said, plain(file)),
              requests: seen.length,
              input: Math.round(sum((r) => r.chars) / 4),
              reported: sum((r) => r.usage?.prompt_tokens),
              output: sum((r) => r.usage?.completion_tokens),
              seconds: Math.round((Date.now() - at) / 1000),
              told: seen.some((r) => r.told),
              failed: seen.filter((r) => r.status !== 200).length,
              calls,
              said,
              ...(error ? { error } : {}),
            });
            writeFileSync(`${OUT}.json`, JSON.stringify({ model: MODEL, rows }, null, 1));
            appendFileSync(
              `${OUT}.log`,
              `## ${n} ${way}: ${task.ask}\n${last
                .slice(1)
                .map(
                  (m: Json) =>
                    `[${m.role}] ${textOf(m.content).slice(0, 1500)}${m.tool_calls ? JSON.stringify(m.tool_calls) : ""}`,
                )
                .join("\n")}\n=> ${said}\n${file}\n\n`,
            );
            const r = rows.at(-1);
            console.log(
              [
                n,
                way,
                r.right ? "right" : "WRONG",
                r.requests,
                r.input,
                r.output,
                `${r.seconds}s`,
                error ?? "",
              ].join("\t"),
            );
          }
        }
        expect(rows.length).toBe(wanted.length * 2);
      } finally {
        model.close();
      }
    });
  },
  7_200_000,
);
