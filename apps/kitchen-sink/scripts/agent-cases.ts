// Use cases of docs/use-cases.md given to the application's own assistant, with a real model: a goal
// in a person's words, then the case's "Done when", checked through the commands. For each it writes
// what the assistant did: its calls, those that failed (where it got stuck), and its answer.
//
//   node scripts/agent-cases.ts [case …]     (all of them without one: D1 D2 D5 F1 K3 M1 M3 M4 S1 S3)
//
// MODEL_ENDPOINT  an OpenAI-compatible endpoint that needs no key (http://127.0.0.1:8790/v1: ai-claude-cli)
// MODEL           the model's name there (sonnet)
// OUT             the folder of agent-cases.json (the current one)
// MINUTES         how long one case may take (10)
//
// It runs on CellB on Node in a data folder of its own, which it empties first, with scripts on and
// no page open. It agrees to what the assistant asks to do, and records it.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { cellbHost, devLogin, viaFetch } from "@statewalker/devkit.app.node/hosts";
import { argsOf, type SessionEvent, stepsOf } from "@statewalker/fragment.assistant/api";
import { kitchenSinkApp } from "../application.ts";
import samples from "../web/assets/samples/index.json" with { type: "json" };
import { app, root } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the commands' answers, as JSON
type Json = any;
type Run = (command: string, args?: object) => Promise<Json>;

interface Case {
  /** What the person says, one message after the other. */
  says: string[];
  /** What is there before, beside the samples. */
  before?(run: Run): Promise<unknown>;
  /** The "Done when": throws, or answers false, when it is not reached. */
  done(run: Run, answers: string[]): Promise<boolean>;
}

const at = (path: string) => `resource://notes/${path}`;
const write = (run: Run, path: string, text: string) =>
  run("system.files/write", { uri: at(path), text });
const read = async (run: Run, path: string) =>
  (await run("system.files/read", { uri: at(path) })).text as string;
const markdown = async (run: Run, path: string) =>
  JSON.stringify(await run("system.files/read-document", { uri: at(path) }));

const CASES: Record<string, Case> = {
  S1: {
    says: ["How do I compare two versions of a file here? Answer from this application's help."],
    done: async (_, [answer = ""]) => /compar/i.test(answer) && answer.length > 80,
  },
  S3: {
    says: [
      'Make a folder "permits" in notes, move the files letter.md and list.csv into it, rename letter.md there to "town-hall.md", and delete draft.md.',
    ],
    before: async (run) => {
      await write(run, "letter.md", "# To the town hall\n");
      await write(run, "list.csv", "paper,sent\nplan,yes\n");
      await write(run, "draft.md", "old\n");
    },
    async done(run) {
      const text = await read(run, "permits/town-hall.md");
      const list = await read(run, "permits/list.csv");
      const { exists } = await run("system.files/stat", { uri: at("draft.md") });
      return text.includes("town hall") && list.includes("plan") && !exists;
    },
  },
  D1: {
    says: [
      'Keep documents/roof-offer.docx as it is now as a version named "First offer". Then make the insulation in it 24 cm thick, and tell me what it was before.',
    ],
    async done(run) {
      const { versions } = await run("org.statewalker.doc-versions/versions", {
        uri: at("documents/roof-offer.docx"),
      });
      const text = await markdown(run, "documents/roof-offer.docx");
      return JSON.stringify(versions).includes("First offer") && /24\s*cm|240\s*mm/.test(text);
    },
  },
  D2: {
    says: [
      "Put a chart of the day and night temperatures of data/temperatures.csv into cabin/diary.md, so that it follows the table when I change it.",
    ],
    done: async (run) => {
      const text = await read(run, "cabin/diary.md");
      // a view that reads the table, not a picture or a copy of its numbers
      return /temperatures\.csv/.test(text) && /```/.test(text);
    },
  },
  D5: {
    says: [
      "Three things to do: call the roofer, order the windows, pay the deposit. I have already paid the deposit. Keep that in my todos.",
    ],
    async done(run) {
      const { items, done = [] } = await run("org.statewalker.todos/list");
      return items.length === 2 && done.some((t: string) => /deposit/i.test(t));
    },
  },
  F1: {
    says: ["Which of my files says something about what keeps the house warm? Name the file."],
    done: async (_, [answer = ""]) => /roof-offer/.test(answer),
  },
  M1: {
    says: [
      'In the project web, make the greeting start with "Welcome" instead of what it says now. Its tests must pass, and it must build without problems.',
    ],
    async done(run) {
      const source = await read(run, "web/src/greet.ts");
      const checked = await run("org.statewalker.developer/check", { project: "web" });
      return /Welcome/.test(source) && !JSON.stringify(checked.problems ?? []).includes('"error"');
    },
  },
  M3: {
    says: ["Deploy the project lab as it is now, and give me the name and number of the release."],
    async done(run) {
      const { deployments } = await run("org.statewalker.deploy/list");
      return deployments.some((d: Json) => d.name === "lab" && d.release === "1");
    },
  },
  M4: {
    says: [
      "In the project tools, write a script counter.ts that counts how many times it was run, in its database, and answers the number. Run it twice, and tell me both answers.",
    ],
    async done(run) {
      const { runs } = await run("org.statewalker.scripts/runs", { project: "tools" });
      const mine = runs.filter((r: Json) => r.file === "counter.ts" && r.state === "ok");
      return mine.length >= 2;
    },
  },
  K3: {
    says: [
      "Start a leave request for Bob: 3 days of vacation from 2027-02-01. I am the one who approves it, and I approve it.",
    ],
    async done(run) {
      const runs = await run("org.statewalker.fsm-process/runs");
      return runs.some((r: Json) => r.process === "LeaveRequest" && r.status === "completed");
    },
  },
};

const {
  MODEL_ENDPOINT: endpoint = "http://127.0.0.1:8790/v1",
  MODEL: model = "sonnet",
  OUT: out = ".",
  MINUTES = "10",
} = process.env;
const asked = process.argv.slice(2);
const unknown = asked.filter((id) => !CASES[id]);
if (unknown.length) throw new Error(`No case ${unknown.join(", ")}: ${Object.keys(CASES)}`);
if (!(await fetch(`${endpoint}/models`).catch(() => undefined))?.ok)
  throw new Error(`No model endpoint at ${endpoint}`);

process.env.STATEWALKER_SCRIPTS = "on";
const RT = "alice/kitchen-sink";
const data = `${root}data/agent-cases`;
const project = `${root}data/agent-cases-project`;
for (const folder of [data, project]) rmSync(folder, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await app.buildWorkerd({ devLogin: true });
// the vault below is made through the debug API, which only this host, on no port, has
const host = await cellbHost(app, project, data, { DEBUG_API: "1" });
const rows: Json[] = [];
try {
  const login = devLogin(host.fetch);
  const api = viaFetch(host.fetch, login);
  const run: Run = (id, args = {}) => api("runtime", RT, "run", id, args);
  await api("runtime", RT, "create", { id: RT, owner: "alice", application: kitchenSinkApp.id });
  // the model's key is kept in the owner's vault, which a page of theirs would open
  const { header } = await createVault("pw");
  await api("profile", "alice", "vaultCreate", header);
  const { port } = await host.connect(RT, "storage" as never, await login("alice"));
  const noFiles = async () => {
    throw new Error("no storages here");
  };
  servePageFiles(
    port as never,
    noFiles,
    vaultAgent(async () => "pw"),
  );
  await run("system.agents/set-key", { key: "none-needed" });
  for (const [key, value] of Object.entries({
    "system.agents/provider": "openai",
    "system.agents/endpoint": endpoint,
    "system.agents/model": model,
    "system.agents/fast-model": model,
    "org.statewalker.assistant/policy-write": "allow",
  }))
    await run("system.workbench/set-setting", { key, value, scope: "user" });
  for (const path of samples)
    await run("system.files/write", {
      uri: at(path),
      base64: readFileSync(`${root}web/assets/samples/${path}`).toString("base64"),
    });

  /** What one message leads to: the assistant's turn, and every approval it waits on given. */
  async function say(text: string, allowed: string[]) {
    await run("org.statewalker.assistant/send", { text });
    for (let i = 0; i < 20; i++) {
      const { approvals } = await run("org.statewalker.assistant/approvals");
      const [next] = approvals;
      if (!next) break;
      allowed.push(next.reason);
      await run("org.statewalker.assistant/answer-approval", { id: next.id, allow: true });
    }
    // the whole session: an approval's answer goes on with the turn, and tells the rest alone
    const { events } = await run("org.statewalker.assistant/history");
    return events as SessionEvent[];
  }

  for (const id of asked.length ? asked : Object.keys(CASES)) {
    const it = CASES[id] as Case;
    const started = Date.now();
    const row: Json = { case: id, says: it.says, done: false, allowed: [] };
    try {
      await it.before?.(run);
      await run("org.statewalker.assistant/clear", { confirm: false });
      let events: SessionEvent[] = [];
      const answers: string[] = [];
      for (const text of it.says) {
        const late = new Promise<never>((_, no) =>
          setTimeout(
            () => no(new Error(`no end after ${MINUTES} minutes`)),
            +MINUTES * 60_000,
          ).unref(),
        );
        events = await Promise.race([say(text, row.allowed), late]);
        answers.push(events.filter((e) => e.role === "agent" && !e.tool).at(-1)?.text ?? "");
      }
      row.answer = answers.join("\n\n");
      const calls = stepsOf(events).filter((s) => s.call);
      row.calls = calls.map((s) => ({
        command: s.event.tool?.command ?? s.event.tool?.name,
        args: argsOf(s.event),
        ...(s.answer?.tool?.ok === false ? { failed: s.answer.text.slice(0, 500) } : {}),
      }));
      row.done = await it.done(run, answers);
    } catch (e) {
      row.error = String((e as Error).message ?? e).slice(0, 1000);
      await run("org.statewalker.assistant/stop").catch(() => {});
    }
    row.seconds = Math.round((Date.now() - started) / 1000);
    rows.push(row);
    writeFileSync(`${out}/agent-cases.json`, `${JSON.stringify({ model, rows }, null, 1)}\n`);
    const failed = row.calls?.filter((c: Json) => c.failed).length ?? 0;
    console.log(
      `${row.done ? "done" : "NOT DONE"}\t${id}\t${row.seconds}s\t${row.calls?.length ?? 0} calls, ${failed} failed\t${row.error ?? ""}`,
    );
  }
} finally {
  await host.close();
}
process.exit(0);
