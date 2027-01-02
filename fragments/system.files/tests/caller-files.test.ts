// A project's FilesApi as a caller may reach it (`ProjectFiles.as`, statewalker/statewalker-root#940):
// what system.agents gives an agent. A folder's copy, move and remove act on what lies under it,
// so the path rules for agents hold there too: a copy takes only what the agent sees, and a folder
// holding an entry it may not change is neither moved nor removed.

import { command, commandToken, defineFragment } from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import { expect, test } from "vitest";
import { Changes, ProjectChanges, ProjectFiles, ReadFile, WriteFile } from "../src/api.js";
import { testRuntime } from "./app.js";

type Op = {
  op: "copy" | "move" | "remove" | "read" | "write" | "mkdir";
  from: string;
  to?: string;
};
const Act = commandToken("test.probe/act", {
  title: "Act",
  access: "read",
  input: s.json<Op>({ type: "object" }),
  output: s.json<{ ok: boolean; text?: string; error?: string }>({ type: "object" }),
});

/** Runs one FilesApi call on "notes" as the caller's agent. */
const probe = defineFragment({
  id: "test.probe",
  contributes: [
    command(Act, async ({ workspace, caller }, { op, from, to }) => {
      const files = workspace
        .mount("notes")
        .require(ProjectFiles)
        .as(asAgent(String(caller), "a"));
      try {
        if (op === "read") {
          const chunks: Uint8Array[] = [];
          for await (const c of files.read(from)) chunks.push(c);
          return { ok: true, text: Buffer.concat(chunks).toString() };
        }
        if (op === "write") await files.write(from, [new TextEncoder().encode(to)]);
        if (op === "mkdir") await files.mkdir(from);
        if (op === "write" || op === "mkdir") {
          const { user, agent } =
            workspace.require(ProjectChanges).writer(`resource://notes${from}`) ?? {};
          return { ok: true, text: `${user} ${agent}` };
        }
        if (op === "remove") return { ok: await files.remove(from) };
        return { ok: await files[op](from, String(to)) };
      } catch (e) {
        return { ok: false, error: String((e as Error).message ?? e) };
      }
    }),
  ],
});

async function project() {
  const s = await testRuntime({ fragments: [probe as never] });
  await s.run(WriteFile, { uri: "resource://notes/docs/a.md", text: "a" });
  await s.run(WriteFile, { uri: "resource://notes/docs/private.md", text: "PRIVATE-7" });
  await s.api("setRules", [
    { path: "resource://notes/docs/private.md", mode: "hidden", agent: true },
  ]);
  const alice = await s.h.login("alice");
  const act = async (op: Op) => (await s.request(Act, op, alice)).value;
  return { ...s, act };
}

test("an agent's folder copy takes only what it sees", async () => {
  const { act, run } = await project();
  expect(await act({ op: "copy", from: "/docs", to: "/docs2" })).toMatchObject({ ok: true });
  expect((await act({ op: "read", from: "/docs2/a.md" }))?.text).toBe("a");
  expect((await act({ op: "read", from: "/docs2/private.md" }))?.text).toBe("");
  await expect(run(ReadFile, { uri: "resource://notes/docs2/private.md" })).rejects.toThrow();
});

test("a folder holding an entry hidden from the agent is neither moved nor removed by it", async () => {
  const { act, run } = await project();
  expect(await act({ op: "move", from: "/docs", to: "/docs3" })).toMatchObject({ ok: false });
  expect(await act({ op: "remove", from: "/docs" })).toMatchObject({ ok: false });
  expect((await run(ReadFile, { uri: "resource://notes/docs/private.md" })).text).toBe("PRIVATE-7");
  await expect(run(ReadFile, { uri: "resource://notes/docs3/a.md" })).rejects.toThrow();
});

test("an agent's folder copy or move onto a folder holding a hidden entry is refused", async () => {
  const { act, run } = await project();
  await run(WriteFile, { uri: "resource://notes/src/private.md", text: "OVERWRITTEN" });
  expect(await act({ op: "copy", from: "/src", to: "/docs" })).toMatchObject({ ok: false });
  expect(await act({ op: "move", from: "/src", to: "/docs" })).toMatchObject({ ok: false });
  expect((await run(ReadFile, { uri: "resource://notes/docs/private.md" })).text).toBe("PRIVATE-7");
  expect((await run(ReadFile, { uri: "resource://notes/src/private.md" })).text).toBe(
    "OVERWRITTEN",
  );
});

test("what an agent's own file tools write is told at once, once, with its writer (#996)", async () => {
  const { act, run } = await project();
  const uri = (path: string) => `resource://notes/${path}`;
  const told = async (op: Op) => {
    const { seq } = await run(Changes, {});
    const answer = await act(op);
    const { batches } = await run(Changes, { since: seq });
    return { answer, uris: batches.flatMap((b) => b.uris).sort() };
  };
  // read before: the text that was kept is not answered again
  expect((await run(ReadFile, { uri: uri("docs/a.md") })).text).toBe("a");
  expect(await told({ op: "write", from: "/docs/a.md", to: "new" })).toEqual({
    answer: { ok: true, text: "alice a" },
    uris: [uri("docs/a.md")],
  });
  expect((await run(ReadFile, { uri: uri("docs/a.md") })).text).toBe("new");
  expect((await told({ op: "write", from: "/b c.md", to: "b" })).uris).toEqual([uri("b c.md")]);
  expect((await told({ op: "copy", from: "/b c.md", to: "/d.md" })).uris).toEqual([uri("d.md")]);
  expect((await told({ op: "move", from: "/d.md", to: "/e.md" })).uris).toEqual([
    uri("d.md"),
    uri("e.md"),
  ]);
  expect((await told({ op: "remove", from: "/e.md" })).uris).toEqual([uri("e.md")]);
  expect((await told({ op: "mkdir", from: "/new" })).uris).toEqual([uri("new")]);
  // a tool makes the folder of each file it writes: one that is there is no change
  expect((await told({ op: "mkdir", from: "/docs" })).uris).toEqual([]);
  // nor is what was refused, or a file that is not there
  expect((await told({ op: "write", from: "/docs/private.md", to: "x" })).uris).toEqual([]);
  expect((await told({ op: "remove", from: "/none.md" })).uris).toEqual([]);
});
