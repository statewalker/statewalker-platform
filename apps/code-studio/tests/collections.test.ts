// Collections and reports in the code studio (statewalker/statewalker-root#1198), on workerd: chosen
// documents of a project, a chat held to them, and a report that is a page of that project.

import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { NewSession, RestOn } from "@statewalker/fragment.chat/api";
import { ListDocuments, MakeCollection } from "@statewalker/fragment.collections/api";
import { ListReports, MakeReport } from "@statewalker/fragment.reports/api";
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
      ".project/manifest.json": JSON.stringify({ name: "roof" }),
      "docs/offer-a.md": "# Offer A\n\nOffer A: 9200 euros, slate, done by May.\n",
      "docs/offer-b.md": "# Offer B\n\nOffer B: 7900 euros, zinc, done by July.\n",
      "src/main.ts": "export const offers = 2;\n",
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
