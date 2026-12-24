// What a fragment hears when a member renames or moves files (`FileMoves`): what is where now, all
// of a move at once, as that member; nothing of a copy; and the files move whatever it throws.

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

const heard: { moves: readonly FileMove[]; caller: boolean }[] = [];
const follower = defineFragment({
  id: "org.statewalker.tests.follower",
  contributes: [
    provide(FileMoves, {
      level: "workspace",
      create: () => ({
        async moved(moves, ctx) {
          heard.push({ moves, caller: !!ctx.caller });
          if (moves.some((m) => m.to.endsWith("bad.md"))) throw new Error("not this one");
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
    { moves: [{ from: at("a.md"), to: at("c.md") }], caller: true },
    {
      moves: [
        { from: at("c.md"), to: at("d/c.md") },
        { from: at("b.md"), to: at("d/b.md") },
      ],
      caller: true,
    },
    { moves: [{ from: at("d"), to: at("e") }], caller: true },
  ]);
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await app.run(Rename, { uri: at("e/b.md"), name: "bad.md" });
  expect(await app.run(StatFile, { uri: at("e/bad.md") })).toMatchObject({ exists: true });
  expect(error).toHaveBeenCalledOnce();
  error.mockRestore();
}, 60_000);
