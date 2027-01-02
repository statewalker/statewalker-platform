// The fragment's test application: a person's project with documents, and the commands run in it.

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { type AnyFragment, commandsOf, withServer } from "@statewalker/core.sdk";
import charts from "@statewalker/fragment.charts";
import markdown from "@statewalker/fragment.markdown";
import office from "@statewalker/fragment.office";
import filesRuntime from "@statewalker/system.files";
import { ListFiles, ReadDocument, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import { LOCALE_SETTING } from "@statewalker/system.l10n/api";
import workbench from "@statewalker/system.workbench";
import * as api from "../src/api.js";
import tools from "../src/index.js";
import texts from "../src/l10n/index.js";
import { server } from "../src/server.js";
import { picture } from "./pdfs.js";

export const IN_WORKERD = navigator.userAgent === "Cloudflare-Workers";
export const AT = "resource://notes/texts";

export const PLAN = `# The plan

We build a *stove*. See ![the plan](plan.png) and [the steps](#steps).

## Steps

1. Dig
2. Lay
`;

export async function application({
  loads = true,
  locale = "",
  withOffice = true,
  more = [] as AnyFragment[],
} = {}) {
  // inside workerd the host has a Worker Loader of its own
  const { loader, running } = IN_WORKERD
    ? { loader: undefined, running: new Set() }
    : (await import("./loader.js")).threads();
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(filesRuntime, filesServer),
      markdown,
      charts,
      ...(withOffice ? [office] : []),
      withServer(tools, server),
      ...more,
      texts,
    ],
    {
      owner: "alice",
      ...(loads && loader ? { bindings: { loader } } : {}),
      ...(locale ? { settings: { [LOCALE_SETTING]: locale } } : {}),
    },
  );
  const write = (name: string, its: Uint8Array | string) =>
    app.run(WriteFile, {
      uri: `${AT}/${name}`,
      base64: Buffer.from(its as string).toString("base64"),
    });
  const read = async (uri: string) => {
    const { base64 = "" } = (await app.run(ReadFile, { uri, encoding: "base64" })) as {
      base64?: string;
    };
    return new Uint8Array(Buffer.from(base64, "base64"));
  };
  const textOf = async (uri: string) =>
    ((await app.run(ReadDocument, { uri })) as { markdown: string }).markdown;
  const names = async (uri = AT) =>
    ((await app.run(ListFiles, { uri })) as { entries: { name: string }[] }).entries
      .map(({ name }) => name)
      .sort();
  await write("plan.md", PLAN);
  await write("plan.png", picture());
  return { app, run: commandsOf(app, api), write, read, textOf, names, running };
}
