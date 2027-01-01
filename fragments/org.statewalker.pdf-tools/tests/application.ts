// The fragment's test application: a person's project with two PDFs, and the commands run in it.

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { type AnyFragment, commandsOf, withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { ListFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import { LOCALE_SETTING } from "@statewalker/system.l10n/api";
import workbench from "@statewalker/system.workbench";
import * as api from "../src/api.js";
import tools from "../src/index.js";
import texts from "../src/l10n/index.js";
import { server } from "../src/server.js";
import { pdf } from "./pdfs.js";

export const IN_WORKERD = navigator.userAgent === "Cloudflare-Workers";
export const AT = "resource://notes/papers";

/** A new folder, PDFium in its "shipped" (on Node, which reads what an application ships from there). */
export async function withPdfium(): Promise<string> {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { shipPdfium } = await import("../scripts/ship-pdfium.js");
  const folder = mkdtempSync(`${tmpdir()}/pdf-tools-`);
  await shipPdfium(folder);
  return folder;
}

/** `shipped`: the folder of the files the application ships; `more`: fragments beside ours. */
export async function application({
  loads = true,
  locale = "",
  shipped = "",
  data = "",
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
      withServer(tools, server),
      texts,
      ...more,
    ],
    {
      owner: "alice",
      ...(loads && loader ? { bindings: { loader } } : {}),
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
  const read = async (uri: string) => {
    const { base64 = "" } = (await app.run(ReadFile, { uri, encoding: "base64" })) as {
      base64?: string;
    };
    return new Uint8Array(Buffer.from(base64, "base64"));
  };
  const names = async (uri = AT) =>
    ((await app.run(ListFiles, { uri })) as { entries: { name: string }[] }).entries
      .map(({ name }) => name)
      .sort();
  await write("a.pdf", await pdf("A", 2));
  await write("b.pdf", await pdf("B", 3));
  return { app, run: commandsOf(app, api), write, read, names, running };
}
