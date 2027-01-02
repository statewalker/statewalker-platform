// The fragment's test application: a person's project, the commands run in it as anybody, and the
// layer's tiles asked for and read as a page does.

import "@statewalker/core.host.node/backends";
import { VectorTile } from "@mapbox/vector-tile";
import { testApplication } from "@statewalker/core.host.node/testing";
import {
  commandsOf,
  defineFragment,
  isFailed,
  command as runs,
  withServer,
} from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import filesRuntime from "@statewalker/system.files";
import { FileContent, Move, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { PbfReader } from "pbf";
import * as api from "../src/api.js";
import layers from "../src/index.js";
import texts from "../src/l10n/index.js";
import { server } from "../src/server.js";

export const LAYER = "resource://notes/town.geojson";

/** What a map does with the adapter: a layer opened, its changes heard. */
const PROBE = "org.statewalker.geo-layers-probe";
const { command } = declare(PROBE);
const isReading = (opened: unknown) => isFailed(opened) && opened["~failed"].code === "reading";
const Open = command("open", {
  title: "Opens a layer",
  access: "read",
  input: { file: s.string(), params: s.optional(s.record(s.string())) },
  output: s.json<api.Opened>({ type: "object" }),
});
const Bytes = command("bytes", {
  title: "Writes bytes",
  access: "write",
  input: { file: s.string(), base64: s.string() },
});
const Behind = command("behind", {
  title: "Writes as a program outside does, which tells nobody",
  access: "write",
  input: { file: s.string(), text: s.string() },
});
const Question = command("question", {
  title: "What a layer is asked of",
  access: "read",
  input: { file: s.string() },
  output: s.json<api.Question | null>({}),
});
const Told = command("told", {
  title: "The tiles told of since it was asked last",
  access: "read",
  input: {},
  output: s.array(s.string()),
});

/** `more`: the fragments of the application beside those that layers need. */
export async function application(more: Parameters<typeof testApplication>[0] = []) {
  let told: string[] = [];
  const probe = defineFragment({
    id: PROBE,
    title: "Probe",
    requires: [api.GeoLayers],
    start: ({ workspace }) =>
      workspace.onPublish((change, payload) => {
        if (change === api.LayerChanged.id) told.push(...(payload as { tiles: string[] }).tiles);
      }),
    contributes: [
      runs(Open, async (ctx, { file, params }) => {
        // as a page does: a file that is still being read is asked for again
        let opened = await ctx.get(api.GeoLayers).open(file, params);
        for (let n = 0; n < 50 && isReading(opened); n++) {
          await new Promise((done) => setTimeout(done, 100));
          opened = await ctx.get(api.GeoLayers).open(file, params);
        }
        if (!("tiles" in opened)) throw new Error(JSON.stringify(opened));
        return opened;
      }),
      runs(Bytes, async ({ workspace }, { file, base64 }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        await workspace.resource(file).require(FileContent).write(bytes);
      }),
      runs(Behind, async ({ workspace }, { file, text }) => {
        const { files, path } = workspace.resource(file).require(FileContent);
        await files.write(path, [new TextEncoder().encode(text)]);
      }),
      runs(Question, async (ctx, { file }) => {
        return (await ctx.get(api.GeoLayers).question(file)) ?? null;
      }),
      runs(Told, async () => {
        const all = told;
        told = [];
        return all;
      }),
    ],
  });
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(filesRuntime, filesServer),
      withServer(layers, server),
      texts,
      probe,
      ...more,
    ],
    { owner: "alice" },
  );
  const ask = async (user: string, path: string, method = "GET") =>
    app.host.fetch(
      new Request(`http://local/runtimes/${app.runtime}/fragments/${api.ID}/${path}`, {
        method,
        headers: { authorization: `Bearer ${await app.host.login(user)}` },
      }),
    );
  const open = (file = LAYER, params?: Record<string, string>) =>
    app.run(Open, { file, ...(params && { params }) }) as Promise<api.Opened>;
  return {
    app,
    run: commandsOf(app, api),
    as: (user: string) =>
      commandsOf({ run: (token, args) => app.runAs(user, token, args) } as typeof app, api),
    ask,
    open,
    question: (file: string) => app.run(Question, { file }),
    write: (text: string, uri = LAYER) => app.run(WriteFile, { uri, text }),
    read: async (uri = LAYER) =>
      JSON.parse(String(((await app.run(ReadFile, { uri })) as { text?: string }).text)),
    behind: (text: string, file = LAYER) => app.run(Behind, { file, text }),
    bytes: (file: string, base64: string) => app.run(Bytes, { file, base64 }),
    move: (from: string, to: string) => app.run(Move, { from, to }),
    /** The tiles that `work` made wrong, of those asked for. */
    changes: async (work: () => Promise<unknown>) => {
      await app.run(Told, {});
      await work();
      return (await app.run(Told, {})) as string[];
    },
    /** What is in a tile, layer by layer. */
    seen: async (tile: string, file = LAYER, user = "alice", params?: Record<string, string>) => {
      const response = await ask(user, `${(await open(file, params)).tiles}/${tile}`);
      if (!response.ok) throw new Error(String(response.status));
      const { layers } = new VectorTile(
        new PbfReader(new Uint8Array(await response.arrayBuffer())),
      );
      return Object.keys(layers)
        .sort()
        .flatMap((layer) =>
          Array.from({ length: layers[layer]?.length ?? 0 }, (_, i) => ({
            layer,
            type: layers[layer]?.feature(i).type,
            ...(layers[layer]?.feature(i).properties as { id: string; v?: unknown; c?: string }),
          })),
        );
    },
  };
}
