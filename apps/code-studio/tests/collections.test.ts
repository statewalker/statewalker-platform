// Collections and reports in the code studio (statewalker/statewalker-root#1198), on workerd: chosen
// documents of a project, a chat held to them, and a report that is a page of that project.

import { servePageFiles } from "@statewalker/core.host/page";
import { WITHOUT_COLLECTIONS } from "@statewalker/core.sdk/access";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { BuildStatus, CleanBuild, ListProblems } from "@statewalker/fragment.build/api";
import { ListTests, RunTests } from "@statewalker/fragment.build-tests/api";
import { NewSession, RestOn } from "@statewalker/fragment.chat/api";
import { ListDocuments, MakeCollection } from "@statewalker/fragment.collections/api";
import { Check } from "@statewalker/fragment.developer/api";
import { ReadPage } from "@statewalker/fragment.preview/api";
import { ListReports, MakeReport } from "@statewalker/fragment.reports/api";
import { RunScript, ID as SCRIPTS } from "@statewalker/fragment.scripts/api";
import { ReadLog, ReadWorker } from "@statewalker/fragment.workers/api";
import { ID as AGENTS, SetProviderKey } from "@statewalker/system.agents/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { GetJob } from "@statewalker/system.jobs/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { ServedModel } from "../../chat/tests/served-model.ts";
import { offersModel } from "../../research/scripts/scripted.ts";
import { codeStudioApp } from "../application.ts";
import { app } from "../scripts/build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const RT = "alice/studio-reports";
const PASSWORD = "correct horse";

let served: ServedModel;
beforeAll(async () => {
  served = await offersModel();
});
afterAll(() => served?.close());

test("workerd: documents of a project are chosen, a chat is held to them, a report is made of them", async () => {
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
    await run(SetProviderKey, { key: "owner-model-key" });
    for (const [key, value] of Object.entries({
      provider: "openai",
      endpoint: `${served.base}/v1`,
      model: "scripted-model",
    }))
      await run(SetSetting, { key: `${AGENTS}/${key}`, value, scope: "user" });

    const project = "resource://notes/roof";
    for (const [path, text] of Object.entries({
      ".project/manifest.json": JSON.stringify({ name: "roof", natures: [SCRIPTS] }),
      "docs/offer-a.md": "# Offer A\n\nOffer A: 9200 euros, slate, done by May.\n",
      "docs/offer-b.md": "# Offer B\n\nOffer B: 7900 euros, zinc, done by July.\n",
      "secret/pin.md": "PIN 4711\n",
      "pin.ts": 'export default (_, { files }) => files.read("secret/pin.md");\n',
      "said.json.ts":
        'export default async (_, { files }) => {\n  throw new Error(await (await files.read("secret/pin.md")).text());\n};\n',
      "wrangler.json": JSON.stringify({ name: "roof", main: "worker.ts" }),
      "worker.ts": 'export default { fetch: () => new Response("a worker") };\n',
    }))
      await run(WriteFile, { uri: `${project}/${path}`, text });
    const { uri: collection } = await run(MakeCollection, {
      title: "Offers",
      files: ["notes/roof/docs"],
    });
    const { documents } = await run(ListDocuments, { collection });
    expect(documents.map((d: Json) => d.path)).toEqual([
      "notes/roof/docs/offer-a.md",
      "notes/roof/docs/offer-b.md",
    ]);
    const chat = await run(NewSession);
    expect(await run(RestOn, { id: chat.id, collection })).toMatchObject({
      rests: { collection, title: "Offers" },
    });

    // its agent is told nothing of the rest, not by a script either, which reads the whole project
    const own = await h.edge?.login("alice");
    const answered = async (files: string[] | undefined, token: { id: string }, args: object) => {
      const agent = asAgent(own ?? "", "assistant");
      const authorization = `Bearer ${files ? withinFiles(agent, files) : agent}`;
      const answer = await h.edge?.fetch(
        new Request("http://local/api/runtime/run", {
          method: "POST",
          headers: { authorization },
          body: JSON.stringify({ name: RT, args: [token.id, args] }),
        }),
      );
      return answer?.text();
    };
    const pin = [ReadFile, { uri: `${project}/secret/pin.md` }] as const;
    const script = [RunScript, { project, file: "pin.ts" }] as const;
    for (const [token, args] of [pin, script]) {
      expect(await answered(undefined, token, args)).toContain("4711");
      expect(await answered(["notes/roof"], token, args)).toContain("4711");
      for (const files of [["notes/roof/docs"], ["notes/roof", "!notes/roof/secret"]])
        expect(await answered(files, token, args)).toMatch(/not-found/);
    }
    // nor by what is made of the whole project, and tells of it: its builds and the problems, its
    // tests, its page, its checks, its Worker
    await run(RunScript, { project, file: "said.json.ts" }).catch(() => undefined);
    expect(await answered(undefined, ListProblems, { project })).toContain("4711");
    for (const token of [
      ListProblems,
      BuildStatus,
      CleanBuild,
      RunTests,
      ListTests,
      Check,
      ReadPage,
      ReadWorker,
      ReadLog,
    ])
      for (const files of [["notes/roof/docs"], ["notes/roof", "!notes/roof/secret"]])
        expect(await answered(files, token, { project }), token.id).toMatch(/not-found|no-project/);
    // a chat on all of it keeps them
    for (const token of [ListProblems, BuildStatus, ListTests, Check, ReadWorker])
      expect(
        await answered(["notes/roof", WITHOUT_COLLECTIONS], token, { project }),
        token.id,
      ).not.toMatch(/not-found|no-project/);
    for (const token of [ListProblems, BuildStatus])
      expect(await answered(["notes/roof", "!notes/roof/secret"], token, {})).not.toMatch(
        /4711|notes\/roof/,
      );

    const { job, uri } = await run(MakeReport, { collection, recipe: "table" });
    let ended: Json;
    await expect
      .poll(
        async () => {
          ended = await run(GetJob, { job });
          return ended.ended !== undefined;
        },
        { timeout: 60_000, interval: 200 },
      )
      .toBe(true);
    expect(ended.error).toBeUndefined();
    const { text } = await run(ReadFile, { uri });
    expect(text).toContain("7900 euros");
    expect(text).toContain("offer-b.md#");
    const { reports } = await run(ListReports, { collection });
    expect(reports).toMatchObject([{ uri, recipe: "table", state: "current" }]);
  });
}, 300_000);
