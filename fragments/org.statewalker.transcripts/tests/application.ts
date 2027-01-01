// The fragment's test application: a person's project with recordings, and the command run in it.

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, defineFragment, provide, withServer } from "@statewalker/core.sdk";
import { Products, type ProductsApi } from "@statewalker/fragment.build/api";
import filesRuntime from "@statewalker/system.files";
import { ListFiles, ReadDocument, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import { LOCALE_SETTING } from "@statewalker/system.l10n/api";
import workbench from "@statewalker/system.workbench";
import { expect, vi } from "vitest";
import * as api from "../src/api.js";
import transcripts from "../src/index.js";
import texts from "../src/l10n/index.js";
import { server } from "../src/server.js";

export const IN_WORKERD = navigator.userAgent === "Cloudflare-Workers";
/** The chain of org.statewalker.build, as far as it is told of files to read again. */
const chain = (told: string[]) =>
  defineFragment({
    id: "org.statewalker.transcripts.tests-chain",
    contributes: [
      provide(Products, {
        level: "workspace",
        create: () =>
          ({
            ready: async (_folder, _steps, again) => void told.push(String(again?.path)),
          }) as ProductsApi as never,
      }),
    ],
  });
export const AT = "resource://notes/talks";

/** `shipped`: the folder of the files the application ships; `dies`: tells when the Worker that hears
 * is ended. */
export async function application({
  locale = "",
  shipped = "",
  data = "",
  dies = () => false as boolean,
  settings = {} as Record<string, unknown>,
} = {}) {
  // inside workerd the host has a Worker Loader of its own
  const loader = IN_WORKERD ? undefined : (await import("./loader.js")).threads({ dies });
  const told: string[] = [];
  const app = await testApplication(
    [
      l10n,
      workbench,
      jobs,
      withServer(filesRuntime, filesServer),
      withServer(transcripts, server),
      texts,
      chain(told),
    ],
    {
      owner: "alice",
      ...(loader ? { bindings: { loader: loader.loader } } : {}),
      ...(shipped ? { shipped } : {}),
      ...(data ? { data } : {}),
      settings: { ...settings, ...(locale ? { [LOCALE_SETTING]: locale } : {}) },
    },
  );
  const write = (name: string, bytes: Uint8Array) =>
    app.run(WriteFile, {
      uri: `${AT}/${name}`,
      base64: Buffer.from(bytes).toString("base64"),
    });
  const read = async (name: string) =>
    ((await app.run(ReadFile, { uri: `${AT}/${name}` })) as { text: string }).text;
  const names = async () =>
    ((await app.run(ListFiles, { uri: AT })) as { entries: { name: string }[] }).entries
      .map(({ name }) => name)
      .sort();
  /** It as a document, or why it is none. */
  const document = (name: string) =>
    app.run(ReadDocument, { uri: `${AT}/${name}` }).then(
      (its) => its as { markdown: string; sections: { title: string; place: object }[] },
      (e) => String(e.data?.reason ?? e),
    );
  /** The job, once it ended. */
  const ended = (job: string | undefined) =>
    vi.waitFor(
      async () => {
        const its = await app.run(GetJob, { job: job as string });
        expect(["complete", "errored"]).toContain(its.status);
        return its;
      },
      { timeout: 100_000, interval: 100 },
    );
  return { app, run: commandsOf(app, api), write, read, names, ended, document, told };
}
