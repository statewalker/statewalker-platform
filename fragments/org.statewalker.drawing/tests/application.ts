// The fragment's test application: a person's project, the commands run in it as anybody, and the
// drawing's tiles asked for and read as a page does.

import "@statewalker/core.host.node/backends";
import { VectorTile } from "@mapbox/vector-tile";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, defineFragment, command as runs, withServer } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import filesRuntime from "@statewalker/system.files";
import { FileContent, Move, Picture, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { PbfReader } from "pbf";
import * as api from "../src/api.js";
import drawing from "../src/index.js";
import texts from "../src/l10n/index.js";
import { server } from "../src/server.js";

export const PLAN = "resource://notes/plan.drawing";

/** What of an object a tile holds: the layer it is in, and what it is drawn with. */
export interface Seen {
  id: string;
  layer: string;
  c: string;
  t?: string;
}

/** What the fragment's views do with its adapter: a drawing opened, its changes heard. */
const PROBE = "org.statewalker.drawing-probe";
const { command } = declare(PROBE);
const Address = command("address", {
  title: "Where its tiles are",
  access: "read",
  input: { file: s.string() },
  output: s.string(),
});
const Pictured = command("pictured", {
  title: "The file as a site shows it",
  access: "read",
  input: { uri: s.string() },
  output: s.string(),
});
const Behind = command("behind", {
  title: "Writes as a program outside does, which tells nobody",
  access: "write",
  input: {
    file: s.string(),
    text: s.string(),
    /** While the file is written here next, and not at once. */
    meanwhile: s.optional(s.boolean()),
  },
});
const Failing = command("failing", {
  title: "The storage fails once, while the file is read",
  access: "write",
  input: { file: s.string() },
});
const Told = command("told", {
  title: "The tiles told of since it was asked last",
  access: "read",
  input: {},
  output: s.array(s.string()),
});

/** `more`: fragments beside ours. */
export async function application(data = "", more: ReturnType<typeof defineFragment>[] = []) {
  let told: string[] = [];
  const probe = defineFragment({
    id: PROBE,
    title: "Probe",
    requires: [api.Drawings],
    start: ({ workspace }) =>
      workspace.onPublish((change, payload) => {
        if (change === api.DrawingChanged.id) told.push(...(payload as { tiles: string[] }).tiles);
      }),
    contributes: [
      runs(Address, async (ctx, { file }) => {
        const opened = await ctx.get(api.Drawings).open(file);
        if (!("tiles" in opened)) throw new Error(JSON.stringify(opened));
        return opened.tiles;
      }),
      runs(
        Pictured,
        async ({ workspace }, { uri }) => (await workspace.resource(uri).view(Picture).open()).body,
      ),
      runs(Behind, async ({ workspace }, { file, text, meanwhile }) => {
        const { files, path } = workspace.resource(file).require(FileContent);
        const { write } = files;
        const theirs = () => write.call(files, path, [new TextEncoder().encode(text)]);
        if (!meanwhile) return theirs();
        files.write = async (...args) => {
          files.write = write;
          await write.apply(files, args);
          await theirs();
        };
      }),
      runs(Failing, async ({ workspace }, { file }) => {
        const { files } = workspace.resource(file).require(FileContent);
        const { read } = files;
        files.read = () => {
          files.read = read;
          throw new Error("fetch failed");
        };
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
      withServer(drawing, server),
      texts,
      probe,
      ...more,
    ],
    { owner: "alice", ...(data ? { data } : {}) },
  );
  const as = (user: string) =>
    commandsOf({ run: (token, args) => app.runAs(user, token, args) } as typeof app, api);
  const ask = async (user: string, path: string, method = "GET") =>
    app.host.fetch(
      new Request(`http://local/runtimes/${app.runtime}/fragments/${api.ID}/${path}`, {
        method,
        headers: { authorization: `Bearer ${await app.host.login(user)}` },
      }),
    );
  return {
    app,
    run: commandsOf(app, api),
    as,
    ask,
    write: (text: string, uri = PLAN) => app.run(WriteFile, { uri, text }),
    read: async (uri = PLAN) =>
      String(((await app.run(ReadFile, { uri })) as { text?: string }).text ?? ""),
    behind: (file: string, text: string, meanwhile = false) =>
      app.run(Behind, { file, text, meanwhile }),
    failing: (file: string) => app.run(Failing, { file }),
    move: (from: string, to: string) => app.run(Move, { from, to }),
    /** Opens the drawing: where its tiles are. */
    tiles: async (file = PLAN) => String(await app.run(Address, { file })),
    /** The picture a site built of notes shows. */
    picture: async (uri = PLAN) => String(await app.run(Pictured, { uri })),
    /** The tiles that `work` made wrong, of those asked for. */
    changes: async (work: () => Promise<unknown>) => {
      await app.run(Told, {});
      await work();
      return (await app.run(Told, {})) as string[];
    },
    /** The tile's objects in the order they are drawn: layer by layer, then as they come. */
    seen: async (path: string, user = "alice"): Promise<Seen[]> => {
      const response = await ask(user, path);
      if (!response.ok) throw new Error(String(response.status));
      const tile = new VectorTile(new PbfReader(new Uint8Array(await response.arrayBuffer())));
      const order = (layer: string) => Number(layer.slice(1)) * 4 + "flgt".indexOf(layer[0] ?? "");
      return Object.keys(tile.layers)
        .sort((a, b) => order(a) - order(b))
        .flatMap((layer) => {
          const its = tile.layers[layer];
          return Array.from(
            { length: its?.length ?? 0 },
            (_, i) => ({ layer, ...its?.feature(i).properties }) as unknown as Seen,
          );
        });
    },
  };
}
