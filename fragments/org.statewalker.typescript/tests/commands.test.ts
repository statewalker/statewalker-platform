// The TypeScript fragment through its commands, on its test application (tests/app.ts): a file's
// symbols, diagnostics, completions, quick info and definitions, as the caller sees the project
// holding it. The service reads only what the caller may read: a member a file is hidden from is
// answered as if it were not there, and the refusal names nothing; an agent never exceeds its user.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { afterEach, expect, test } from "vitest";
import {
  Completions,
  DefinitionAt,
  Diagnostics,
  FormatText,
  LanguageServerRequest,
  QuickInfoAt,
  ReferencesAt,
  RenameSymbol,
  Symbols,
} from "../src/api.js";
import { edited } from "../src/commands.js";
import { useTypeScriptLibs } from "../src/libs.js";
import { nodeLibs } from "../src/node.js";
import { type Json, RT, start } from "./app.js";

const MAIN = "resource://notes/web/src/main.ts";
const GREET = "resource://notes/web/src/greet.ts";
const SECRET = "resource://notes/web/src/secret.ts";
const MANIFEST = "resource://notes/web/.project/manifest.json";

const main = `import { greet } from "./greet";
import { key } from "./secret";

document.title = greet("Alice") + key;
`;
const greet = `/** A greeting. */
export function greet(name: string): string {
  return \`Hello, \${name}\`;
}
`;

/** A module hidden from bob: a literal type, a doc comment and an interface he must not learn. */
const secret = `/** The vault's key, k-42. */
export const key: "k-42" = "k-42";
export interface Vault { pin: number }
`;

afterEach(() => useTypeScriptLibs(nodeLibs));

async function project() {
  const s = await start();
  await s.ok(s.alice, WriteFile, { uri: MANIFEST, text: '{ "name": "web" }' });
  await s.ok(s.alice, WriteFile, { uri: MAIN, text: main });
  await s.ok(s.alice, WriteFile, { uri: GREET, text: greet });
  await s.ok(s.alice, WriteFile, { uri: SECRET, text: secret });
  return s;
}

test("a file's symbols, diagnostics, quick info and definition, for its owner", async () => {
  const { ok, alice } = await project();
  const { symbols } = await ok(alice, Symbols, { uri: GREET });
  expect(symbols.map((s: Json) => [s.name, s.kind, s.line])).toEqual([["greet", "function", 2]]);
  expect((await ok(alice, Diagnostics, { uri: MAIN })).diagnostics).toEqual([]);

  const { info } = await ok(alice, QuickInfoAt, { uri: MAIN, line: 4, column: 18 });
  expect(info.text).toMatch(/greet\(name: string\): string/);
  expect(info.documentation).toBe("A greeting.");

  const { definitions } = await ok(alice, DefinitionAt, { uri: MAIN, line: 4, column: 18 });
  expect(definitions).toEqual([
    expect.objectContaining({ uri: GREET, path: "src/greet.ts", line: 2, column: 17 }),
  ]);
}, 60_000);

test("an editor's unsaved text is answered without being written; a write is followed", async () => {
  const { ok, alice } = await project();
  const broken = main.replace('greet("Alice")', "greet(42)");
  const { diagnostics } = await ok(alice, Diagnostics, { uri: MAIN, text: broken });
  expect(diagnostics.map((d: Json) => [d.code, d.line])).toEqual([[2345, 4]]);
  expect((await ok(alice, ReadFile, { uri: MAIN })).text).toBe(main);
  expect((await ok(alice, Diagnostics, { uri: MAIN })).diagnostics).toEqual([]);

  // a write elsewhere in the project: the answers follow it
  await ok(alice, WriteFile, { uri: GREET, text: greet.replace("name: string", "name: number") });
  const after = await ok(alice, Diagnostics, { uri: MAIN });
  expect(after.diagnostics.map((d: Json) => d.code)).toEqual([2345]);
}, 60_000);

test("completions at a position, where the word being typed starts", async () => {
  const { ok, alice } = await project();
  const text = `${main}document.tit`;
  const { from, entries } = await ok(alice, Completions, { uri: MAIN, text, offset: text.length });
  expect(from).toBe(text.length - 3);
  expect(entries.map((e: Json) => e.name)).toContain("title");
}, 60_000);

test("the project is the folder with .project/manifest.json: files outside it are not in it", async () => {
  const { ok, alice } = await project();
  await ok(alice, WriteFile, { uri: "resource://notes/outside.ts", text: "export const o = 1;\n" });
  const text = `${main}import { o } from "../../outside";\n`;
  const { diagnostics } = await ok(alice, Diagnostics, { uri: MAIN, text });
  expect(diagnostics.map((d: Json) => [d.code, d.line])).toEqual([[2307, 5]]);
}, 60_000);

test("a member a file is hidden from: not in their project, never named, its own answers refused", async () => {
  const { ok, run, alice, bob, rules } = await project();
  await rules([{ path: SECRET, mode: "hidden", user: "bob" }]);
  // alice sees it
  expect((await ok(alice, Diagnostics, { uri: MAIN })).diagnostics).toEqual([]);
  // bob's project has no secret.ts: its import is a missing module for him
  const { diagnostics } = await ok(bob, Diagnostics, { uri: MAIN });
  expect(diagnostics.map((d: Json) => [d.code, d.line])).toEqual([[2307, 2]]);
  expect(JSON.stringify(diagnostics)).not.toMatch(/k-42|Vault|pin/);
  // its import, used in main.ts: nothing of its type, its documentation or its file
  const used = main.indexOf("+ key") + 2;
  const { info } = await ok(bob, QuickInfoAt, { uri: MAIN, offset: used });
  expect(info.text).toBe("import key");
  expect(JSON.stringify(info)).not.toMatch(/k-42|vault/i);
  const { definitions } = await ok(bob, DefinitionAt, { uri: MAIN, offset: used });
  expect(JSON.stringify(definitions)).not.toMatch(/secret|k-42/);
  // nor what it exports, as completions of the import
  const probe = `import { } from "./secret";\n${main}`;
  const listed = await ok(bob, Completions, { uri: MAIN, text: probe, offset: 9 });
  expect(listed.entries.map((e: Json) => e.name)).not.toContain("Vault");
  expect(JSON.stringify(listed)).not.toMatch(/k-42|Vault/);
  // alice, who sees it, gets all of it: the test asks the right questions
  const hers = await ok(alice, QuickInfoAt, { uri: MAIN, offset: used });
  expect(hers.info.text).toMatch(/"k-42"/);
  expect(
    (await ok(alice, Completions, { uri: MAIN, text: probe, offset: 9 })).entries.map(
      (e: Json) => e.name,
    ),
  ).toContain("Vault");
  // the hidden file itself: refused exactly as a file that is not there, its text never shown
  const NONE = "resource://notes/web/src/nothere.ts";
  for (const command of [Symbols, Diagnostics, QuickInfoAt, DefinitionAt, Completions]) {
    // the arguments each takes (an argument it does not take is refused before it runs)
    const at = command === Symbols || command === Diagnostics ? {} : { offset: 0 };
    const r = await run(bob, command, { uri: SECRET, ...at });
    const missing = await run(bob, command, { uri: NONE, ...at });
    expect([r.status, missing.status], command.id).toEqual([404, 404]);
    expect(String(r.error).replace(SECRET, NONE)).toBe(String(missing.error));
    expect(String(r.error)).not.toMatch(/k-42/);
  }
  // nor does an unsaved text of it reach anything
  expect((await run(bob, Diagnostics, { uri: SECRET, text: "x" })).status).toBe(404);
  // nor does the language server protocol
  const hover = { method: "textDocument/hover", params: { position: { line: 0, character: 0 } } };
  expect((await run(bob, LanguageServerRequest, { uri: SECRET, ...hover })).status).toBe(404);
  const problems = { uri: MAIN, method: "textDocument/diagnostic" };
  expect((await ok(bob, LanguageServerRequest, problems)).result.items).toHaveLength(1);
}, 60_000);

test("an agent never exceeds its user: path rules for agents hold", async () => {
  const { ok, run, agent, rules } = await project();
  expect((await ok(agent, Symbols, { uri: SECRET })).symbols.map((s: Json) => s.name)).toEqual([
    "key",
    "Vault",
  ]);
  await rules([{ path: SECRET, mode: "hidden", agent: true }]);
  expect((await run(agent, Symbols, { uri: SECRET })).status).toBe(404);
  const { diagnostics } = await ok(agent, Diagnostics, { uri: MAIN });
  expect(diagnostics.map((d: Json) => d.code)).toEqual([2307]);
  // completions are an editor's, not an agent's tool
  expect((await run(agent, Completions, { uri: MAIN, offset: 0 })).status).toBe(403);
  const hover = { uri: MAIN, method: "textDocument/hover" };
  expect((await run(agent, LanguageServerRequest, hover)).status).toBe(403);
}, 60_000);

test("a stranger is refused; a file that is not code has no symbols", async () => {
  const { ok, run, alice, mallory } = await project();
  expect((await run(mallory, Symbols, { uri: GREET })).status).toBeGreaterThanOrEqual(403);
  await ok(alice, WriteFile, { uri: "resource://notes/web/README.md", text: "# Web\n" });
  expect(await ok(alice, Symbols, { uri: "resource://notes/web/README.md" })).toEqual({
    symbols: [],
  });
}, 60_000);

test("a host that gave no libraries: the commands say the service is not there", async () => {
  const { run, alice } = await project();
  useTypeScriptLibs(undefined);
  const r = await run(alice, Symbols, { uri: GREET });
  // its declared error (statewalker/statewalker-root#1010): a code a caller can act on
  expect(r.status).toBe(422);
  expect(r.code).toBe("no-libs");
  expect(r.error).toMatch(/TypeScript's libraries are not set up on this host/);
}, 60_000);

test("a tsconfig.json naming a target but no lib gets that target's libraries", async () => {
  const { ok, alice } = await project();
  await ok(alice, WriteFile, {
    uri: "resource://notes/web/tsconfig.json",
    text: '{ "compilerOptions": { "target": "ES2020" } }',
  });
  const uri = "resource://notes/web/src/list.ts";
  await ok(alice, WriteFile, { uri, text: "export const a: number[] = [1].map((x) => x);\n" });
  expect((await ok(alice, Diagnostics, { uri })).diagnostics).toEqual([]);
  // and libraries it names, with the DOM's
  await ok(alice, WriteFile, {
    uri: "resource://notes/web/tsconfig.json",
    text: '{ "compilerOptions": { "lib": ["ES2023", "DOM"] } }',
  });
  const text = "export const b = [3, 1].toSorted();\ndocument.title = String(b);\n";
  expect((await ok(alice, Diagnostics, { uri, text })).diagnostics).toEqual([]);
}, 60_000);

test("files whose names an address reads otherwise: asked about, and defined in, by their address", async () => {
  const { ok, alice } = await start();
  const root = "resource://notes/web %231";
  const write = (path: string, text: string) =>
    ok(alice, WriteFile, { uri: `${root}/${path}`, text });
  await write(".project/manifest.json", '{ "name": "web" }');
  await write("greet%23.ts", greet);
  await write("main.ts", main.replace("./greet", "./greet#").replace(/import .*secret";/, ""));
  const at = { uri: `${root}/main.ts`, line: 4, column: 18 };
  const { definitions } = await ok(alice, DefinitionAt, at);
  expect(definitions[0]).toMatchObject({ uri: `${root}/greet%23.ts`, path: "greet#.ts" });
  const { symbols } = await ok(alice, Symbols, { uri: definitions[0].uri });
  expect(symbols.map((s: Json) => s.name)).toEqual(["greet"]);
}, 60_000);

test("references, across the project's files; a rename changes them all, the editor's own aside", async () => {
  const { h, ok, run, rules, alice, bob } = await project();
  const at = { uri: MAIN, line: 4, column: 18 };
  const { references } = await ok(alice, ReferencesAt, at);
  expect(references.map((r: Json) => [r.path, r.line])).toEqual(
    expect.arrayContaining([
      ["src/greet.ts", 2],
      ["src/main.ts", 1],
      ["src/main.ts", 4],
    ]),
  );
  expect(references.find((r: Json) => r.line === 4)).toMatchObject({
    uri: MAIN,
    text: 'document.title = greet("Alice") + key;',
  });

  // from an editor with unsaved text: its own changes come back, the other files are written
  const text = `// a note\n${main}`;
  const typed = { ...at, line: 5, text };
  const renamed = await ok(alice, RenameSymbol, { ...typed, name: "welcome" });
  expect(renamed.files.sort()).toEqual([GREET, MAIN]);
  expect(renamed.edits).toHaveLength(2);
  expect(text.slice(renamed.edits[0].from, renamed.edits[0].to)).toBe("greet");
  expect((await ok(alice, ReadFile, { uri: GREET })).text).toContain("function welcome(name");
  expect((await ok(alice, ReadFile, { uri: MAIN })).text).toBe(main);

  // with no text (an agent, a script), the file named is written too
  await ok(alice, RenameSymbol, { uri: GREET, line: 2, column: 17, name: "greet" });
  expect((await ok(alice, ReadFile, { uri: GREET })).text).toBe(greet);

  const refused = async (args: object) => (await run(alice, RenameSymbol, args)).error;
  expect(await refused({ ...at, name: "a b" })).toContain('"a b" is not a name');
  // nothing is there, or a library's
  expect(await refused({ uri: MAIN, line: 3, column: 1, name: "x" })).toContain("can't be renamed");
  expect(await refused({ uri: MAIN, line: 4, column: 1, name: "x" })).toContain("can't be renamed");

  // a member who may not write one of the files changes none
  await h.api("runtime", RT, "share", "bob", "editor");
  await rules([{ path: GREET, mode: "read", user: "bob" }]);
  expect((await run(bob, RenameSymbol, { ...at, name: "hey" })).status).toBe(403);
  expect((await ok(alice, ReadFile, { uri: MAIN })).text).toBe(main);
}, 60_000);

test("a file that changed since the service read it is not touched, nor any other; again, it is renamed", async () => {
  // a disk's folder: what another program writes there is told to nobody
  const root = mkdtempSync(join(tmpdir(), "ts-rename-"));
  try {
    const disk = join(root, "greet.ts");
    const user = 'import { greet } from "./greet";\ngreet();\n';
    writeFileSync(disk, "export function greet() {}\n");
    writeFileSync(join(root, "main.ts"), user);
    const { ok, run, alice } = await start([
      "notes",
      { name: "disk", files: { backend: "node", root } },
    ]);
    const at = { uri: "resource://disk/main.ts", line: 2, column: 1 };
    expect((await ok(alice, ReferencesAt, at)).references).toHaveLength(3);
    // read as a file too, so that its text is kept here
    await ok(alice, ReadFile, { uri: "resource://disk/greet.ts" });
    const now = "// a comment from git pull, say\nexport function greet() {}\n";
    writeFileSync(disk, now);
    const refused = await run(alice, RenameSymbol, { ...at, name: "welcome" });
    expect(refused.code).toBe("changed");
    expect(refused.error).toContain("/disk/greet.ts");
    expect(readFileSync(disk, "utf8")).toBe(now);
    expect(readFileSync(join(root, "main.ts"), "utf8")).toBe(user);
    await ok(alice, RenameSymbol, { ...at, name: "welcome" });
    expect(readFileSync(disk, "utf8")).toBe(now.replace("greet", "welcome"));
    expect(readFileSync(join(root, "main.ts"), "utf8")).toBe(
      'import { welcome } from "./greet";\nwelcome();\n',
    );
  } finally {
    rmSync(root, { recursive: true });
  }
}, 60_000);

test("a build's output is no source: what it declares again is no error", async () => {
  const { ok, alice } = await project();
  const uri = "resource://notes/web/src/plain.ts";
  await ok(alice, WriteFile, { uri, text: "const count: number = 1;\nconsole.log(count);\n" });
  await ok(alice, WriteFile, {
    uri: "resource://notes/web/build/src/plain.js",
    text: "const count = 1;\nconsole.log(count);\n",
  });
  await ok(alice, WriteFile, {
    uri: "resource://notes/web/src/two.ts",
    text: "const count = 2;\n",
  });
  expect((await ok(alice, Diagnostics, { uri })).diagnostics).toEqual([]);
  const { references } = await ok(alice, ReferencesAt, { uri, line: 1, column: 7 });
  expect(references.map((r: Json) => r.path)).toEqual(["src/plain.ts", "src/plain.ts"]);
}, 60_000);

test("a text laid out: indented as it is, spaces where they go", async () => {
  const { ok, alice } = await project();
  const text = "function a( ){\n    return   {b:1}\n}\n";
  const { edits } = await ok(alice, FormatText, { uri: MAIN, text });
  expect(edited(text, edits)).toBe("function a() {\n    return { b: 1 }\n}\n");
}, 60_000);

test("the language server protocol: each method about the text it is given, as the caller sees it", async () => {
  const { ok, run, alice } = await project();
  const lsp = async (who: typeof alice, method: string, text: string, position?: object) =>
    (
      await ok(who, LanguageServerRequest, {
        uri: MAIN,
        text,
        method: `textDocument/${method}`,
        params: { textDocument: { uri: MAIN }, position },
      })
    ).result;
  const call = 'greet("Alice")';
  const where = { line: 3, character: main.split("\n")[3]?.indexOf(call) ?? 0 };

  const broken = main.replace(call, "greet(42)");
  expect((await lsp(alice, "diagnostic", broken)).items).toEqual([
    expect.objectContaining({
      range: { start: { line: 3, character: 23 }, end: { line: 3, character: 25 } },
      severity: 1,
      code: 2345,
    }),
  ]);
  const hover = await lsp(alice, "hover", main, where);
  expect(hover.contents.value).toMatch(
    /^```typescript\n.*greet\(name: string\)[\s\S]*A greeting\.$/,
  );
  expect(hover.range.start).toEqual(where);
  expect(await lsp(alice, "definition", main, where)).toEqual([
    { uri: GREET, range: { start: { line: 1, character: 16 }, end: { line: 1, character: 16 } } },
  ]);
  const used = await lsp(alice, "references", main, where);
  expect(used).toContainEqual(
    expect.objectContaining({ uri: MAIN, text: 'document.title = greet("Alice") + key;' }),
  );
  // a comment is text: what looks like a tag in it is none; its code stays as it is
  const generic =
    "/** Gives `Set<T>` or Promise<T>. */\nfunction made(a: number) {}\nmade(1);\nconst b = 12;\n";
  const said = await lsp(alice, "hover", generic, { line: 2, character: 1 });
  expect(said.contents.value).toMatch(/Gives `Set<T>` or Promise&lt;T>\.$/);
  const shown = await lsp(alice, "signatureHelp", generic, { line: 2, character: 5 });
  expect(shown.signatures[0].documentation.value).toBe("Gives `Set<T>` or Promise&lt;T>.");
  // a number is no name to complete
  expect((await lsp(alice, "completion", generic, { line: 3, character: 12 })).items).toEqual([]);

  const help = await lsp(alice, "signatureHelp", main, {
    line: 3,
    character: where.character + "greet(".length,
  });
  expect(help).toMatchObject({ activeParameter: 0, activeSignature: 0 });
  const [{ label, parameters }] = help.signatures;
  expect(label).toBe("greet(name: string): string");
  expect(label.slice(...parameters[0].label)).toBe("name: string");
  // Windows line ends: the same places
  const typed = `${main}document.tit`.replaceAll("\n", "\r\n");
  const list = await lsp(alice, "completion", typed, { line: 4, character: 12 });
  const item = list.items.find((i: Json) => i.label === "title");
  expect(item.textEdit).toEqual({
    range: { start: { line: 4, character: 9 }, end: { line: 4, character: 12 } },
    newText: "title",
  });
  expect(await lsp(alice, "formatting", "const  a=1;\n")).not.toEqual([]);

  // nothing is there: the protocol's null
  expect(await lsp(alice, "hover", main, { line: 99, character: 0 })).toBeUndefined();
  const unknown = { uri: MAIN, method: "textDocument/toString" };
  expect((await run(alice, LanguageServerRequest, unknown)).status).toBe(422);
  expect((await run(alice, LanguageServerRequest, { uri: MAIN, method: "toString" })).status).toBe(
    422,
  );
}, 60_000);

test("code inside a note is answered as a module beside it, for one who may read the note", async () => {
  const { ok, run, alice } = await start();
  const NOTE = "resource://notes/web/Plan.md";
  await ok(alice, WriteFile, { uri: MANIFEST, text: '{ "name": "web" }' });
  await ok(alice, WriteFile, { uri: GREET, text: greet });
  await ok(alice, WriteFile, { uri: NOTE, text: "# Plan\n" });
  const text = 'import { greet } from "./src/greet";\nconst words = greet("A");\nwords.toUp';
  const ask = (more: object) =>
    ok(alice, LanguageServerRequest, {
      uri: NOTE,
      text,
      method: "textDocument/completion",
      params: { position: { line: 2, character: 10 } },
      ...more,
    }) as Promise<{ result?: { items: { label: string }[] } }>;
  const { result } = await ask({ language: "javascript" });
  expect(result?.items.map((item) => item.label)).toContain("toUpperCase");
  // the note itself is no code
  expect(
    (
      await run(alice, LanguageServerRequest, {
        uri: `${NOTE}x`,
        text,
        method: "textDocument/hover",
        language: "typescript",
      })
    ).status,
  ).toBe(404);
});
