// An AI application made in the code studio (statewalker/statewalker-root#1201), on workerd: from the
// template, a page that answers from the project's own folder with the owner's model; deployed, it
// asks the model once that deployment was allowed to, and a visitor of its public address has a limit.

import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { ListProblems, NewProject } from "@statewalker/fragment.build/api";
import { Deploy, SetVisitors } from "@statewalker/fragment.deploy/api";
import { ReadGrant, RunScript, ID as SCRIPTS, SetGrant } from "@statewalker/fragment.scripts/api";
import { ID as AGENTS, GetModelUsage, SetProviderKey } from "@statewalker/system.agents/api";
import { WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type ServedModel, serveModel } from "../../chat/tests/served-model.ts";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const RT = "alice/studio-ai";
const KEY = "owner-model-key-77c1";
const PASSWORD = "correct horse";
const QUESTION = "When is the workshop open?";

let served: ServedModel;
/** What the model was sent. */
const told: string[] = [];
beforeAll(async () => {
  // it says what the first source says, and cites it
  served = await serveModel(({ messages }) => {
    const text = JSON.stringify(messages);
    told.push(text);
    const [, cite] = /(\[\[\/[^\]]*opening-hours[^\]]*\]\]) \(/.exec(text) ?? [];
    return cite ? `From Tuesday to Saturday ${cite}.` : "I don't know.";
  });
});
afterAll(() => served?.close());

test("workerd: a page answers from a folder; deployed, once it may and within a visitor's limit", async () => {
  await runOnHost(app, "workerd", async (h: HostRun) => {
    await h.api("runtime", RT, "create", {
      id: RT,
      owner: "alice",
      application: codeStudioApp.id,
    });
    const run = (token: { id: string }, args: object = {}) =>
      h.api("runtime", RT, "run", token.id, args) as Promise<Json>;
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
      endpoint: `${served.base}/v1`,
      model: "scripted-model",
    }))
      await run(SetSetting, { key: `${AGENTS}/${key}`, value, scope: "user" });

    const { project } = await run(NewProject, {
      uri: "resource://notes",
      name: "workshop",
      template: `${SCRIPTS}/answers`,
    });
    // beside the page, a script that a schedule or a person runs
    await run(WriteFile, {
      uri: `${project}/ask.ts`,
      text: "export default (question, { ai }) => ai.ask('docs', question);\n",
    });
    const asks = async (input: string) => run(RunScript, { project, file: "ask.ts", input });
    expect((await asks(QUESTION)).error.message).toMatch(/an administrator allows it/);
    expect((await run(ListProblems, { project })).problems).toEqual([]);
    await run(SetGrant, { project, ai: { tokens: 100_000 } });
    const answered = await asks(QUESTION);
    expect(answered.error).toBeUndefined();
    expect(JSON.parse(answered.answer)).toEqual({
      text: "From Tuesday to Saturday [1].",
      sources: [expect.objectContaining({ path: "docs/opening-hours.md", title: "Opening hours" })],
    });
    expect(JSON.stringify(answered)).not.toContain(KEY);
    const { ai } = await run(ReadGrant, { project });
    expect(ai).toMatchObject({ asked: true, used: expect.any(Number) });
    expect(ai.used).toBeGreaterThan(0);
    // the owner sees whose they were
    const { lines } = await run(GetModelUsage);
    expect(lines).toEqual([expect.objectContaining({ for: SCRIPTS, user: "" })]);

    // deployed: what the project may do, the deployment may not
    const { deployment } = await run(Deploy, { project });
    const { url } = await run(SetVisitors, {
      deployment: deployment.name,
      visitors: "everyone",
    });
    const visit = async (question?: string) => {
      const answer = await h.edge?.fetch(
        new Request(url, {
          ...(question && { method: "POST", body: new URLSearchParams({ question }) }),
        }),
      );
      return { status: answer?.status, text: (await answer?.text()) ?? "" };
    };
    expect((await visit()).text).toContain("<form method=");
    const before = told.length;
    const closed = await visit(QUESTION);
    expect(closed).toMatchObject({ status: 503, text: expect.not.stringContaining("Tuesday") });
    expect(told.length).toBe(before);

    // the owner allows it here, with little for each visitor
    const deployed = deployment.uri;
    expect((await run(ReadGrant, { project: deployed })).grant).toEqual({ commands: [] });
    await run(SetGrant, { project: deployed, ai: { tokens: 100_000, visitor: 1 } });
    const open = await visit(QUESTION);
    expect(open).toMatchObject({ status: 200 });
    expect(open.text).toContain('From Tuesday to Saturday <a href="#source-1">[1]</a>.');
    // once is all that one visitor has today
    expect((await visit(QUESTION)).status).toBe(503);
  });
}, 300_000);
