// The fragment's test application: a person's project with recordings, and the command run in it.

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { ListFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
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
export const AT = "resource://notes/talks";

/** `shipped`: the folder of the files the application ships; `dies`: tells when the Worker that hears
 * is ended. */
export async function application({
  locale = "",
  shipped = "",
  data = "",
  dies = () => false as boolean,
} = {}) {
  // inside workerd the host has a Worker Loader of its own
  const loader = IN_WORKERD ? undefined : (await import("./loader.js")).threads({ dies });
  const app = await testApplication(
    [
      l10n,
      workbench,
      jobs,
      withServer(filesRuntime, filesServer),
      withServer(transcripts, server),
      texts,
    ],
    {
      owner: "alice",
      ...(loader ? { bindings: { loader: loader.loader } } : {}),
      ...(shipped ? { shipped } : {}),
      ...(data ? { data } : {}),
      ...(locale ? { settings: { [LOCALE_SETTING]: locale } } : {}),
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
  return { app, run: commandsOf(app, api), write, read, names, ended };
}
