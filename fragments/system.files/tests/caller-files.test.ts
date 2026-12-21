// A project's FilesApi as a caller may reach it (`ProjectFiles.as`, statewalker/statewalker-root#940):
// what system.agents gives an agent. A folder's copy, move and remove act on what lies under it,
// so the path rules for agents hold there too: a copy takes only what the agent sees, and a folder
// holding an entry it may not change is neither moved nor removed.

import { asAgent } from "@statewalker/core.app-runtime/access";
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { expect, test } from "vitest";
import { ProjectFiles, ReadFile, WriteFile } from "../src/api.js";
import { testRuntime } from "./app.js";

type Op = { op: "copy" | "move" | "remove" | "read"; from: string; to?: string };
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
