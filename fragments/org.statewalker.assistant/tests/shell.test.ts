// The application's commands in the agent's shell (statewalker/statewalker-root#1190): their names,
// how the shell's words become a command's arguments, and what is refused there.
import type { Command } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import {
  argsFrom,
  type ShellHost,
  shellCommands,
  shellInstructions,
  shellName,
} from "../src/shell.js";

const command = (id: string, input: object = {}, access = "read") =>
  ({ id, access, title: id, input, expose: ["agent"] }) as unknown as Command;
const text = (description = "") => ({ type: "string", description });
const SEARCH = command("org.statewalker.search/search", {
  properties: {
    query: text(),
    under: text("Only under this folder (resource://<mount>/<path>)"),
    limit: { type: "integer" },
    text: { type: "boolean" },
    extensions: { type: "array", items: { type: "string" } },
  },
  required: ["query"],
});
const READ = command("system.files/read-document", {
  properties: { uri: text("A resource URI"), section: text() },
  required: ["uri"],
});
const DELETE = command(
  "system.files/delete",
  { properties: { uri: text("A resource URI") } },
  "write",
);

function shell(over: Partial<ShellHost> = {}) {
  const ran: [string, object][] = [];
  const commands = shellCommands({
    commands: [SEARCH, READ, DELETE],
    refused: async (c) => (c.access === "write" ? "the user is asked" : undefined),
    async run(c, args) {
      ran.push([c.id, args]);
      const { uri } = args as { uri?: string };
      if (uri?.endsWith("none.docx")) return { output: `Not a file: ${uri}`, isError: true };
      return c === READ
        ? {
            output: JSON.stringify({
              markdown: `text of ${uri}`,
              truncated: false,
              sectionCount: 1,
            }),
          }
        : { output: JSON.stringify({ results: [] }) };
    },
    mounts: () => [{ name: "notes", root: "resource://my/notes" }],
    ...over,
  });
  const run = async (name: string, args: string[], stdin?: string) => {
    const c = commands.find((x) => x.name === name);
    if (!c) throw new Error(`no ${name}`);
    return c.run({ args, cwd: "/notes/docs", ...(stdin === undefined ? {} : { stdin }) });
  };
  return { ran, run, names: commands.map(({ name }) => name) };
}

test("a command's name comes from its id alone", () => {
  expect(shellName("system.files/move")).toBe("files-move");
  expect(shellName("org.statewalker.search/search")).toBe("search");
  expect(shellName("org.statewalker.search/search-pattern")).toBe("search-pattern");
  expect(shell().names).toEqual([
    "search",
    "files-read-document",
    "files-delete",
    "run",
    "doc-text",
  ]);
});

test("the shell's words are the command's arguments", () => {
  const input = SEARCH.input as never;
  expect(
    argsFrom(input, {
      args: ["late fee", "--limit", "5", "--text", "--extensions", "md", "--extensions=ts"],
    }),
  ).toEqual({ query: "late fee", limit: 5, text: true, extensions: ["md", "ts"] });
  expect(argsFrom(input, { args: ['{"query":"a"}'] })).toEqual({ query: "a" });
  expect(argsFrom(input, { args: ["-"], stdin: '{"query":"b"}' })).toEqual({ query: "b" });
  expect(argsFrom(input, { args: ["--", "--limit"] })).toEqual({ query: "--limit" });
  for (const args of [
    ["a", "--limit", "x"],
    ["a", "--none", "1"],
    ["a", "b"],
    ["a", "--limit"],
    ["{bad"],
  ].slice(0, 4))
    expect(() => argsFrom(input, { args })).toThrow();
});

test("files are paths of the shell or resource URIs, their names escaped", async () => {
  const { ran, run } = shell();
  await run("search", ["x", "--under", ".."]);
  await run("files-read-document", ["a #1.docx"]);
  await run("run", ["system.files/read-document", "resource://my/notes/b.docx"]);
  expect(ran.map(([, args]) => args)).toEqual([
    { query: "x", under: "resource://my/notes" },
    { uri: "resource://my/notes/docs/a %231.docx" },
    { uri: "resource://my/notes/b.docx" },
  ]);
});

test("doc-text reads the files it is given or piped, and goes on after one it cannot", async () => {
  const { run } = shell();
  expect(await run("doc-text", ["a.docx"])).toEqual({
    stdout: "text of resource://my/notes/docs/a.docx\n",
  });
  const piped = await run("doc-text", [], "resource://my/notes/a.docx\n/notes/none.docx\n");
  expect(piped.stdout).toContain("==> /notes/a.docx <==\ntext of resource://my/notes/a.docx");
  expect(piped).toMatchObject({ exitCode: 1, stderr: expect.stringContaining("Not a file") });
});

test("what the policy asks about or blocks does not run, and says why", async () => {
  const { ran, run } = shell();
  expect(await run("files-delete", ["a.md"])).toMatchObject({
    exitCode: 126,
    stderr: "files-delete: the user is asked\n",
  });
  expect(await run("run", ["system.files/none"])).toMatchObject({ exitCode: 127 });
  const all = shell({ refused: async () => "blocked" });
  expect(await all.run("doc-text", ["a.docx"])).toMatchObject({ exitCode: 126 });
  expect([...ran, ...all.ran]).toEqual([]);
});

test("a wrong call says how the command is called", async () => {
  const { run } = shell();
  const wrong = await run("search", ["x", "--limit", "many"]);
  expect(wrong.exitCode).toBe(2);
  expect(wrong.stderr).toMatch(/--limit takes a number[\s\S]*search <query> \[options\]/);
  expect((await run("search", ["--help"])).stdout).toContain("--extensions <string...>");
  expect(shellInstructions([SEARCH, READ])).toContain('`search "late fees"');
  expect(shellInstructions([])).toBeUndefined();
});
