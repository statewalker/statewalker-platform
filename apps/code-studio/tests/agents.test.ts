// The code studio's agent turn on every host that runs statewalker-ai's harness
// (statewalker/statewalker-root#942): CellB on Node and on Bun, workerd, Cloudflare (`wrangler dev`)
// and CellB in a page. The owner keeps the model's key in her vault and names the model in her own
// settings; the model is statewalker-ai's scripted model, served by this test as an
// OpenAI-compatible endpoint (`CALL <tool> <args>` calls a tool, then it answers "RESULT: …").
// With writes allowed, the agent edits a project's module through system.files' write command, after
// git's checkpoint of the mount. The studio has more commands than an agent is given as tools: it
// finds one (find-commands, or choose-commands, whose helper this test plays) and runs it with
// run_command, under the owner's policy for that command. Run as it is, on CellB on Node and workerd; `AGENTS_HOSTS` names
// others (CI's `apps` matrix runs Bun, the page and Cloudflare).

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type Host, type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import {
  AnswerApproval,
  Approvals,
  ChooseCommands,
  ReadSkill,
  Send,
  UndoRun,
} from "@statewalker/fragment.assistant/api";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { ID as NOTEBOOKS } from "@statewalker/fragment.build-notebooks/api";
import { Deploy, ListDeployments } from "@statewalker/fragment.deploy/api";
import { Check } from "@statewalker/fragment.developer/api";
import { Commit, Init, ListCheckpoints, Log } from "@statewalker/fragment.git/api";
import { previewView, ShowPreview } from "@statewalker/fragment.preview/api";
import {
  EraseData,
  ListRuns,
  ListScripts,
  QueryData,
  RunScript,
  ID as SCRIPTS,
  SetGrant,
  SetSchedule,
  SetVariable,
} from "@statewalker/fragment.scripts/api";
import { FindCommands } from "@statewalker/fragment.search/api";
import { ID as AGENTS, GetAgentsStatus, SetProviderKey } from "@statewalker/system.agents/api";
import { EditFile, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { dialogsView, SetSetting } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";
import { FILES, GREET, PROJECT, RT } from "../scripts/code-studio.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const KEY = "owner-model-key-7c1d";
const PASSWORD = "correct horse";
const HOSTS = (process.env.AGENTS_HOSTS ?? "cellb,workerd").split(",") as Host[];

let model: ScriptedModel;
let endpoint: { server: Server; base: string };

/** What the helper was asked. */
const helped: string[] = [];
/** Its answer, as the endpoint streams it. */
const streamed = (content: string) => {
  const chunk = (delta: object, finish_reason: string | null) =>
    `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "scripted-model", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  return `${chunk({ role: "assistant", content }, null)}${chunk({}, "stop")}data: [DONE]\n\n`;
};

beforeAll(async () => {
  model = scriptedModel();
  const server = createServer(async (req, res) => {
    // CellB in a page reaches the model from the page's origin
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString();
    // the helper that chooses commands: a request of its own, answered with a list
    if (body.includes("You choose commands of an application")) {
      helped.push(body);
      res.writeHead(200, { "content-type": "text/event-stream", ...cors });
      res.end(streamed(`${ReadFile.id}: read it\nno.such/command: invented`));
      return;
    }
    const response = await model.fetch(
      new Request(`http://127.0.0.1${req.url ?? "/"}`, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([k, v]) =>
          typeof v === "string" ? [[k, v] as [string, string]] : [],
        ),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...cors });
    if (response.body) for await (const c of response.body) res.write(c);
    res.end();
  });
  // an idle connection is kept: closed after 5 seconds, it may go just as a host asks on it again
  server.keepAliveTimeout = 0;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  endpoint = { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
});

afterAll(() => {
  endpoint?.server.close();
  endpoint?.server.closeAllConnections();
});

const tool = (id: string) => id.replace(/[^A-Za-z0-9_-]+/g, "_");
/** A command run once found. */
const runs = (command: string, args: object) =>
  `CALL run_command ${JSON.stringify({ command, args })}`;
const call = (id: string, args: object = {}) => `CALL ${tool(id)} ${JSON.stringify(args)}`;

/** The runtime of alice, whose agents may write unasked and work with the scripted model; answers
 * what runs a command as her. */
async function studio(h: HostRun) {
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: codeStudioApp.id,
  });
  const run = (token: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", token.id, args) as Promise<Json>;
  expect(await run(GetAgentsStatus)).toMatchObject({ available: true });

  // the owner's model: her vault's key (a page holding her password), her own settings
  const { header } = await createVault(PASSWORD);
  await h.api("profile", "alice", "vaultCreate", header);
  servePageFiles(
    (await h.connect(RT, "storage")) as never,
    async () => {
      throw new Error("no storages here");
    },
    vaultAgent(async () => PASSWORD),
  );
  await run(SetProviderKey, { key: KEY });
  for (const [key, value] of Object.entries({
    provider: "openai",
    endpoint: `${endpoint.base}/v1`,
    model: "scripted-model",
  }))
    await run(SetSetting, { key: `${AGENTS}/${key}`, value, scope: "user" });
  await run(SetSetting, {
    key: "org.statewalker.assistant/policy-write",
    value: "allow",
    scope: "user",
  });
  return run;
}

test.each(HOSTS)(
  "%s: an agent edits a project after a checkpoint, on the harness",
  async (host) => {
    await runOnHost(app, host, async (h: HostRun) => {
      const run = await studio(h);

      // the web app's project
      for (const [path, text] of Object.entries(FILES))
        await run(WriteFile, { uri: `${PROJECT}/${path}`, text });

      // the agent's write, through system.files' command, after a checkpoint of the mount
      const MOUNT = "resource://notes";
      const before = (await run(ListCheckpoints, { project: MOUNT })).checkpoints.length;
      const agentText = FILES["src/greet.ts"]?.replace("Hello", "Hi") ?? "";
      const { events } = await run(Send, {
        text: runs(WriteFile.id, { uri: GREET, text: agentText }),
      });
      const written = events.map((e: Json) => `${e.role}: ${e.text}`);
      expect(written.at(-1)).toMatch(/^agent: RESULT: /);
      expect((await run(ReadFile, { uri: GREET })).text).toBe(agentText);
      const { checkpoints } = await run(ListCheckpoints, { project: MOUNT });
      expect(checkpoints).toHaveLength(before + 2);
      expect(checkpoints[0].message).toMatch(/After an agent run/);
      expect(checkpoints[1].message).toMatch(/Before an agent run/);
      // the turn says what it changed, to undo, and to undo that
      const { by, mark, files } = events.at(-1).changes;
      expect(files).toEqual([GREET]);
      const { undone } = await run(UndoRun, { by, mark });
      expect((await run(ReadFile, { uri: GREET })).text).toBe(FILES["src/greet.ts"]);
      await run(UndoRun, { by, mark: undone.mark });
      expect((await run(ReadFile, { uri: GREET })).text).toBe(agentText);
      // shown as the command it ran
      expect(events.find((e: Json) => e.tool?.command)?.tool.command).toBe(WriteFile.id);

      // its tools are those that find the commands, and few others; the rest is told in words
      const sent = model.requests.at(-1);
      expect(sent?.tools).toEqual(
        expect.arrayContaining([tool(FindCommands.id), tool(ChooseCommands.id), "run_command"]),
      );
      expect(sent?.tools).not.toContain(tool(WriteFile.id));
      expect(sent?.system).toMatch(/The categories, .*Files \(\d+: .*files/);

      // it finds a command by words, by a category, and by a tag
      const said = async (text: string) => {
        const answer = (await run(Send, { text })).events as Json[];
        return answer.map((e) => `${e.role}: ${e.text}`).join("\n");
      };
      for (const query of [
        { query: "move or rename a file" },
        { category: "Files", limit: 50 },
        { tags: ["files.write.organize"], limit: 50 },
      ])
        expect(await said(call(FindCommands.id, query)), JSON.stringify(query)).toContain(
          '"id":"system.files/move"',
        );

      // the helper reads the studio's commands; only a command that exists comes of its answer
      const chosen = await said(call(ChooseCommands.id, { task: "Show me the greeting" }));
      expect(chosen).toContain(`"id":"${ReadFile.id}"`);
      expect(chosen).toContain('"why":"read it"');
      expect(chosen).not.toContain("invented");
      expect(helped.at(-1)).toContain(WriteFile.id);

      // the policy is the found command's: a write asked about waits, naming it, and is not made;
      // an unknown command and wrong arguments ask nobody
      const policy = "org.statewalker.assistant/policy-write";
      await run(SetSetting, { key: policy, value: "ask", scope: "user" });
      expect(await said(runs("system.files/none", {}))).toMatch(/failed: .*no command/);
      expect(await said(runs(WriteFile.id, { text: "no address" }))).toMatch(/failed: .*Invalid/);
      expect((await run(Approvals)).approvals).toEqual([]);
      await run(Send, { text: runs(WriteFile.id, { uri: GREET, text: "never" }) });
      expect(JSON.stringify((await run(Approvals)).approvals)).toContain(WriteFile.id);
      expect((await run(ReadFile, { uri: GREET })).text).toBe(agentText);
    });
  },
  600_000,
);

const SCRIPT = `import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async ({ name }: { name: string }, { sql }: ScriptContext) => {
  await sql("create table if not exists met (name text)");
  await sql\`insert into met values (\${name})\`;
  const rows = await sql("select count(*) as n from meet");
  return \`Hello \${name}, the \${rows[0].n}\`;
};
`;

test.each(HOSTS)(
  "%s: an agent writes a script, reads its error and corrects it; a schedule asks first",
  async (host) => {
    // on Node and Bun scripts run where the server's operator says so
    vi.stubEnv("STATEWALKER_SCRIPTS", "on");
    await runOnHost(app, host, async (h: HostRun) => {
      const run = await studio(h);
      const said = async (text: string) => {
        const { events } = await run(Send, { text });
        return (events as Json[]).map((e) => `${e.role}: ${e.text}`).join("\n");
      };
      const TOOLS = "resource://notes/tools";
      const ran = { project: "tools", file: "greet.ts" };

      // told of the scripts in every session, whose guide it reads as a skill
      const guide = await said(call(ReadSkill.id, { skill: "scripts" }));
      expect(guide).toContain("export default async");
      const sent = model.requests.at(-1);
      expect(sent?.system).toContain("- scripts: ");
      expect(sent?.tools).toContain(tool(ReadSkill.id));

      // as the guide says: the project, the file, a build, a run
      const manifest = JSON.stringify({ name: "tools", natures: [SCRIPTS] });
      await said(runs(WriteFile.id, { uri: `${TOOLS}/.project/manifest.json`, text: manifest }));
      await said(runs(WriteFile.id, { uri: `${TOOLS}/greet.ts`, text: SCRIPT }));
      await said(runs(Build.id, { project: "tools" }));
      expect(await said(runs(ListProblems.id, { project: "tools" }))).toContain('"problems":[]');
      const go = runs(RunScript.id, { ...ran, input: { name: "Ada" } });
      const failed = await said(go);
      expect(failed).toContain("no such table: meet");
      await said(
        runs(WriteFile.id, { uri: `${TOOLS}/greet.ts`, text: SCRIPT.replace("meet", "met") }),
      );
      await said(runs(Build.id, { project: "tools" }));
      expect(await said(go)).toContain("Hello Ada, the 2");
      expect(
        await said(runs(QueryData.id, { project: "tools", sql: "select * from met" })),
      ).toContain("Ada");
      // the runs say who ran them, and through whom
      const kept = (await run(ListRuns, { project: "tools" })).runs as Json[];
      expect(kept.map((r) => r.state)).toEqual(["ok", "failed"]);
      expect(kept[0]).toMatchObject({ by: "alice", agent: expect.any(String) });

      // a schedule asks, though writes run unasked: nothing is set before the answer
      await run(Send, { text: runs(SetSchedule.id, { ...ran, every: "1 day" }) });
      const [asked] = (await run(Approvals)).approvals;
      expect(JSON.stringify(asked)).toContain(SetSchedule.id);
      const schedules = async () => (await run(ListScripts, { project: "tools" })).schedules;
      expect(await schedules()).toEqual([]);
      await run(AnswerApproval, { id: asked.id, allow: true });
      expect(await schedules()).toMatchObject([{ file: "greet.ts", every: "1 day", on: true }]);

      // what is for people alone
      for (const { id } of [SetVariable, SetGrant, EraseData])
        expect(await said(runs(id, { project: "tools" })), id).toContain("There is no command");
    });
  },
  600_000,
);

const NOTEBOOK = `# Rain

\`\`\`js
const days = await FileAttachment("rain.csv").csv({ typed: true );
\`\`\`

\${d3.sum(days, (d) => d.rain)} mm in all.
`;

test.each(HOSTS)(
  "%s: an agent writes a notebook, checks it, corrects it, commits it; deploying it asks first",
  async (host) => {
    await runOnHost(app, host, async (h: HostRun) => {
      const run = await studio(h);
      const said = async (text: string) => {
        const { events } = await run(Send, { text });
        return (events as Json[]).map((e) => `${e.role}: ${e.text}`).join("\n");
      };
      const RAIN = "resource://notes/rain";
      const project = "rain";

      // told in every session how to work, with the check among its tools; the notebooks' guide is a skill
      expect(await said(call(ReadSkill.id, { skill: "notebooks" }))).toContain(
        "Its blocks of code are cells",
      );
      const tools = model.requests.at(-1)?.tools;
      expect(tools).toEqual(expect.arrayContaining([tool(Check.id), tool(ReadSkill.id)]));
      expect(model.requests.at(-1)?.system).toContain(`Run ${Check.id} after each change`);

      // as the guide says; the packages stay on the CDN, since nothing here opens the page
      const builders = [{ id: NOTEBOOKS, packages: "cdn" }];
      for (const [path, text] of Object.entries({
        ".project/manifest.json": JSON.stringify({ name: project, builders }),
        "AGENTS.md": "Rain is in millimetres.",
        "rain.csv": "day,rain\n1,4\n2,12\n",
        "index.md": NOTEBOOK,
      }))
        await said(runs(WriteFile.id, { uri: `${RAIN}/${path}`, text }));
      // the cell that does not compile, where it is
      const wrong = await said(call(Check.id, { project }));
      expect(wrong).toContain('"ok":false');
      expect(wrong).toMatch(new RegExp(`"uri":"${RAIN}/index.md","line":4`));
      expect(wrong).toContain("it shows once the build works");

      // its user's page answers for the notebook that builds: here a subscriber in its place
      const page = new Subscriber("page", await h.connect(RT));
      const view = previewView("alice");
      await run(ShowPreview, { project });
      let shown: Json = { errors: 1, console: [{ level: "error", text: "days is not defined" }] };
      page.stub.onChange(() => {
        const { asked, version } = page.model(view) ?? {};
        if (asked && shown.id !== asked.id) {
          shown.id = asked.id;
          void page.act(view, "told", {
            path: "/",
            title: "Rain",
            text: "Rain 16 mm in all.",
            ...shown,
            version,
          });
        }
      });
      await said(
        runs(EditFile.id, {
          uri: `${RAIN}/index.md`,
          edits: [{ old: "typed: true )", new: "typed: true })" }],
        }),
      );
      const ran = await said(call(Check.id, { project }));
      expect(ran).toContain('"from":"Page","message":"days is not defined"');
      shown = { errors: 0, console: [] };
      const right = await said(call(Check.id, { project }));
      expect(right).toContain('"ok":true');
      expect(right).toContain("16 mm in all");
      // the project in front of its user, and its rules
      expect(model.requests.at(-1)?.system).toContain("Rain is in millimetres.");

      // a repository is its user's to make; an agent commits to it, asking though writes run
      // unasked: nothing runs before the answer
      const dialogs = dialogsView("alice");
      const asked = () => page.model(dialogs)?.dialog;
      expect(await said(runs(Init.id, { project: RAIN }))).toContain("failed: No ");
      await run(Init, { project: RAIN });
      const committed = said(runs(Commit.id, { project: RAIN, message: "The rain" }));
      await page.until(() => asked()?.message?.includes(Commit.id), 30_000);
      // Init left out what the builds write
      expect(asked().changes).toMatch(/ {4}The rain\n\n\? \.gitignore\n(.*\n)*\? \.project\//);
      expect((await run(Log, { project: RAIN })).commits).toEqual([]);
      await page.act(dialogs, "answer", { id: asked().id, choice: "allow" });
      await committed;
      expect(await said(runs(Log.id, { project: RAIN }))).toContain("The rain");

      // so does a deployment
      const sent = said(runs(Deploy.id, { project }));
      await page.until(() => asked()?.message?.includes(Deploy.id), 30_000);
      expect((await run(ListDeployments)).deployments).toEqual([]);
      await page.act(dialogs, "answer", { id: asked().id, choice: "allow" });
      expect(await sent).toContain("resource://deployed/rain");
      expect((await run(ListDeployments)).deployments).toMatchObject([{ name: project }]);
    });
  },
  600_000,
);
