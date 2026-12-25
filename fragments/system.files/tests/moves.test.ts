// What a fragment hears when a member renames or moves files (`FileMoves`): what is where now, each
// file as it moves and then that all did, as that member; nothing of a copy; and the files move
// whatever it throws.

import { testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, provide, withServer } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test, vi } from "vitest";
import {
  CopyTo,
  type FileMove,
  FileMoves,
  Move,
  MoveTo,
  NewFolder,
  Rename,
  StatFile,
  WriteFile,
} from "../src/api.js";
import files from "../src/index.js";
import { server } from "../src/server.js";

const heard: (FileMove | string)[] = [];
const follower = defineFragment({
  id: "org.statewalker.tests.follower",
  contributes: [
    provide(FileMoves, {
      level: "workspace",
      create: () => ({
        moved(move) {
          heard.push(move);
          if (move.to.endsWith("bad.md")) throw new Error("not this one");
        },
        async settled(ctx) {
          heard.push(ctx.caller ? "settled, as the member" : "settled");
        },
      }),
    }),
  ],
});
const at = (path: string) => `resource://notes/${path}`;

test("a rename and a move are told, as the member; a copy is not", async () => {
  const app = await testApplication([l10n, workbench, withServer(files, server), follower]);
  for (const name of ["a.md", "b.md"]) await app.run(WriteFile, { uri: at(name), text: name });
  await app.run(NewFolder, { uri: at(""), name: "d" });
  await app.run(Rename, { uri: at("a.md"), name: "c.md" });
  await app.run(CopyTo, { from: [at("c.md")], to: at("d") });
  await app.run(MoveTo, { from: [at("c.md"), at("b.md")], to: at("d"), onClash: "replace" });
  await app.run(Move, { from: at("d"), to: at("e") });
  expect(heard).toEqual([
    { from: at("a.md"), to: at("c.md") },
    "settled, as the member",
    { from: at("c.md"), to: at("d/c.md") },
    { from: at("b.md"), to: at("d/b.md") },
    "settled, as the member",
    { from: at("d"), to: at("e") },
    "settled, as the member",
  ]);
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await app.run(Rename, { uri: at("e/b.md"), name: "bad.md" });
  expect(await app.run(StatFile, { uri: at("e/bad.md") })).toMatchObject({ exists: true });
  expect(error).toHaveBeenCalledOnce();
  error.mockRestore();
}, 60_000);
