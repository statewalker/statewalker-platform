// The application's commands in the agent's shell (statewalker/statewalker-root#1190): each command
// exposed to agents is a command of the harness's `bash` tool, so that its answer pipes into `jq`,
// `grep` and the files with no request of the model between (`search "late fees" | jq -r
// '.results[].uri' | doc-text | grep -i penalty`). It runs as the member's agent, under the same
// policy as the tools; one the policy asks the member about is refused, since a line of the shell
// cannot wait for an answer: the agent calls it as a tool then.

import type { Command, Mount } from "@statewalker/core.sdk";
import { childUri, pathIn, within } from "@statewalker/core.sdk";
import type { AgentShellCommand, AgentShellRun } from "@statewalker/system.agents/api";

/** The shell's command that runs any of them by its id. */
export const RUN_ANY = "run";
/** The shell's command that writes documents as text, and the command it reads them with. */
export const DOC_TEXT = "doc-text";
export const READ_DOCUMENT = "system.files/read-document";

/** What the shell needs of the turn: its commands, how one is decided and run, the projects. */
export interface ShellHost {
  commands: readonly Command[];
  /** Why the policy does not let the agent run it from a script, if it doesn't. */
  refused(command: Command): Promise<string | undefined>;
  run(
    command: Command,
    args: Record<string, unknown>,
  ): Promise<{ output: string; isError?: boolean }>;
  mounts(): readonly Pick<Mount, "name" | "root">[];
}

type Schema = {
  type?: string | string[];
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: unknown[];
};
const inputOf = (c: Command) => (c.input ?? {}) as Schema;

/** A command's name in the shell, from its id alone, so that it stays when fragments come and go:
 * its fragment's last name and its own (`system.files/move` is `files-move`), the fragment's once
 * where its own begins with it (`org.statewalker.search/search-pattern` is `search-pattern`). */
export function shellName(id: string): string {
  const slash = id.lastIndexOf("/");
  const own = id.slice(slash + 1);
  const fragment = id.slice(0, slash).split(".").pop() ?? "";
  return own === fragment || own.startsWith(`${fragment}-`) ? own : `${fragment}-${own}`;
}

/** The commands by their names in the shell; of two with one name, the first (`run` has both). */
export function shellNames(commands: readonly Command[]): Map<string, Command> {
  const names = new Map<string, Command>();
  for (const c of commands) {
    const name = shellName(c.id);
    if (name !== RUN_ANY && name !== DOC_TEXT && !names.has(name)) names.set(name, c);
  }
  return names;
}

/** A mistake in how a command was called. */
class Usage extends Error {}

/** The arguments that are always files or folders, by their names: any word is a path. */
const FILES = /^(uris?|under|folders?|left|right|a|b|definition)$/;
/** Those that take a file or something else (a project's name, a version): a
 * word is a path where it looks like one (`/notes`, `./a.md`). No other argument is changed. */
const FILE_OR_NAME = /^(from|to|files?|database|base|build|project)$/;
const isPath = (name: string, word: string) =>
  FILES.test(name) || (FILE_OR_NAME.test(name) && /^(\.{0,2}\/|\.{1,2}$)/.test(word));

/** A path of the shell's files (`/notes/a.md`) as the resource URI commands take. */
export function uriOfPath(mounts: ReturnType<ShellHost["mounts"]>, path: string): string {
  const m = mounts.find(({ name }) => within(path, `/${name}`));
  return m ? childUri(m.root, path.slice(m.name.length + 2)) : path;
}
/** A resource URI as a path of the shell's files. */
export function pathOfUri(mounts: ReturnType<ShellHost["mounts"]>, uri: string): string {
  const m = mounts.find(({ root }) => within(uri, root));
  return m ? `/${m.name}/${pathIn(m.root, uri) ?? ""}`.replace(/\/$/, "") : uri;
}

const absolute = (cwd: string, path: string) => {
  const out: string[] = [];
  for (const p of (path.startsWith("/") ? path : `${cwd}/${path}`).split("/"))
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  return `/${out.join("/")}`;
};

/** A word of the command line as the property `name` takes it. */
function wordAs(name: string, schema: Schema | undefined, word: string, uri: Uris): unknown {
  const types = [schema?.type ?? []].flat();
  if (types.includes("string") || schema?.enum) return isPath(name, word) ? uri(word) : word;
  if (types.includes("integer") || types.includes("number")) {
    const n = Number(word);
    if (!word.trim() || Number.isNaN(n)) throw new Usage(`--${name} takes a number, not "${word}"`);
    return n;
  }
  if (types.includes("boolean")) {
    if (word !== "true" && word !== "false") throw new Usage(`--${name} takes true or false`);
    return word === "true";
  }
  try {
    return jsonAs(name, schema, JSON.parse(word), uri);
  } catch {
    if (types.length) throw new Usage(`--${name} takes JSON`);
    return word;
  }
}
type Uris = (word: string) => string;

/** A value given as JSON, its files as URIs as they are in words; the rest as it was given. */
function jsonAs(name: string, schema: Schema | undefined, value: unknown, uri: Uris): unknown {
  if (Array.isArray(value)) return value.map((v) => jsonAs(name, schema?.items, v, uri));
  const text = schema?.enum || [schema?.type ?? []].flat().includes("string");
  return text && value && typeof value === "string" && isPath(name, value) ? uri(value) : value;
}

/** The arguments a command is called with, from the shell's words: one JSON object (or `-`, from
 * what is piped in), or options by the names of its input, the rest being its required arguments
 * in order. */
export function argsFrom(
  input: Schema,
  { args: words, stdin }: Pick<AgentShellRun, "args" | "stdin">,
  uri: Uris = (word) => word,
): Record<string, unknown> {
  const properties = input.properties ?? {};
  const json = words[0] === "-" ? (stdin ?? "") : words[0]?.trimStart().startsWith("{") && words[0];
  if (words.length === 1 && json !== false && json !== undefined) {
    let given: unknown;
    try {
      given = JSON.parse(json);
    } catch (e) {
      throw new Usage(`not JSON: ${(e as Error).message}`);
    }
    if (typeof given !== "object" || given === null || Array.isArray(given))
      throw new Usage("the arguments are one JSON object");
    return Object.fromEntries(
      Object.entries(given).map(([name, v]) => [name, jsonAs(name, properties[name], v, uri)]),
    );
  }
  const out: Record<string, unknown> = {};
  // each word without a name, and the list that it may go on with (`--files a b`)
  const rest: { word: string; list?: string }[] = [];
  let list: string | undefined;
  const set = (name: string, word: string) => {
    const schema = properties[name];
    if (schema?.type === "array" && !word.trimStart().startsWith("["))
      out[name] = [...((out[name] as unknown[]) ?? []), wordAs(name, schema.items, word, uri)];
    else out[name] = wordAs(name, schema, word, uri);
  };
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    if (word === "--") {
      rest.push(...words.slice(i + 1).map((word) => ({ word })));
      break;
    }
    const option = /^--([A-Za-z][\w-]*)(?:=([\s\S]*))?$/.exec(word);
    if (!option) {
      rest.push(list === undefined ? { word } : { word, list });
      continue;
    }
    const [, name = "", inline] = option;
    if (!Object.hasOwn(properties, name)) throw new Usage(`no option --${name}`);
    list = properties[name]?.type === "array" && inline === undefined ? name : undefined;
    if (inline !== undefined) set(name, inline);
    else if (properties[name]?.type === "boolean" && !/^(true|false)$/.test(words[i + 1] ?? ""))
      out[name] = true;
    else if (++i < words.length) set(name, words[i] as string);
    else throw new Usage(`--${name} needs a value`);
  }
  // the required ones; its first option where it has none (`files-list /notes`)
  const required = input.required?.length ? input.required : Object.keys(properties).slice(0, 1);
  const wanted = required.filter((name) => !Object.hasOwn(out, name));
  for (const [i, { word, list }] of rest.entries()) {
    const name = wanted[i] ?? list;
    if (name === undefined) throw new Usage(`one argument too many: "${word}"`);
    set(name, word);
  }
  return out;
}

/** How a command is called, from its input. */
export function usageOf(name: string, c: Command): string {
  const { properties = {}, required = [] } = inputOf(c);
  const kind = (s: Schema): string =>
    s.enum
      ? s.enum.join("|")
      : s.type === "array"
        ? `${kind(s.items ?? {})}...`
        : [s.type ?? "json"].flat().join("|");
  const options = Object.entries(properties).map(
    ([key, s]) =>
      `  --${key} <${kind(s)}>${required.includes(key) ? " (required)" : ""}${s.description ? `  ${s.description}` : ""}`,
  );
  return [
    `${name} ${required.map((r) => `<${r}>`).join(" ")}`.trim() +
      (options.length ? " [options]" : ""),
    `${c.title ?? c.id}${c.description ? `. ${c.description}` : ""} (${c.id}, a ${c.access ?? "write"})`,
    ...options,
    `Or one JSON object of them, as an argument or piped into "${name} -". A file is /project/file, ./file or its URI. It answers JSON.`,
    "",
  ].join("\n");
}

const failed = (name: string, message: string, exitCode: number) => ({
  stderr: `${name}: ${message}\n`,
  exitCode,
});

/** The application's commands as the shell's. */
export function shellCommands(host: ShellHost): AgentShellCommand[] {
  const names = shellNames(host.commands);
  const uris =
    (cwd: string): Uris =>
    (word) =>
      /^[a-z][a-z0-9+.-]*:\/\//i.test(word) ? word : uriOfPath(host.mounts(), absolute(cwd, word));

  const call = async (name: string, c: Command, run: AgentShellRun) => {
    if (run.args.includes("--help")) return { stdout: usageOf(name, c) };
    let args: Record<string, unknown>;
    try {
      args = argsFrom(inputOf(c), run, uris(run.cwd));
    } catch (e) {
      if (!(e instanceof Usage)) throw e;
      return failed(name, `${e.message}\n${usageOf(name, c)}`.trimEnd(), 2);
    }
    const refused = await host.refused(c);
    if (refused) return failed(name, refused, 126);
    const { output, isError } = await host.run(c, args);
    return isError ? failed(name, output, 1) : { stdout: `${output}\n` };
  };

  const any: AgentShellCommand = {
    name: RUN_ANY,
    async run(run) {
      const [id, ...args] = run.args;
      if (!id || id === "--help")
        return { stdout: `${RUN_ANY} <command id> [arguments]\n${[...names.keys()].join("\n")}\n` };
      const c = names.get(id) ?? host.commands.find((x) => x.id === id);
      return c
        ? call(id, c, { ...run, args })
        : failed(RUN_ANY, `there is no command ${id} for agents here`, 127);
    },
  };

  const reader = host.commands.find(({ id }) => id === READ_DOCUMENT);
  const text: AgentShellCommand = {
    name: DOC_TEXT,
    async run({ args, stdin, cwd }) {
      const words = args.length ? args : (stdin ?? "").split("\n").filter((l) => l.trim());
      if (!words.length || words[0] === "--help")
        return failed(
          DOC_TEXT,
          `${DOC_TEXT} <file>... writes documents (PDF, Word, Excel, PowerPoint, Markdown) as Markdown; without a file it reads their paths or resource:// URIs from its input, one a line`,
          words.length ? 0 : 2,
        );
      const refused = await host.refused(reader as Command);
      if (refused) return failed(DOC_TEXT, refused, 126);
      const files = [...new Set(words.map((w) => uris(cwd)(w.trim())))];
      const out: string[] = [];
      const errors: string[] = [];
      for (const uri of files) {
        const read = async (section?: string) => {
          const r = await host.run(reader as Command, { uri, ...(section ? { section } : {}) });
          if (r.isError) throw new Error(r.output);
          return JSON.parse(r.output) as {
            markdown: string;
            truncated: boolean;
            sectionCount: number;
          };
        };
        try {
          if (files.length > 1) out.push(`==> ${pathOfUri(host.mounts(), uri)} <==`);
          const whole = await read();
          out.push(whole.markdown);
          if (whole.truncated)
            errors.push(
              `${uri}: cut at ${whole.markdown.length} characters; read its ${whole.sectionCount} sections one by one: ${shellName(READ_DOCUMENT)} <file> --section <key>`,
            );
        } catch (e) {
          errors.push(String((e as Error).message));
        }
      }
      return {
        stdout: out.length ? `${out.join("\n")}\n` : "",
        ...(errors.length
          ? { stderr: errors.map((e) => `${DOC_TEXT}: ${e}\n`).join(""), exitCode: 1 }
          : {}),
      };
    },
  };

  return [
    ...[...names].map(
      ([name, c]): AgentShellCommand => ({ name, run: (run) => call(name, c, run) }),
    ),
    any,
    ...(reader ? [text] : []),
  ];
}

/** What the agent is told of them. */
export function shellInstructions(commands: readonly Command[]): string | undefined {
  if (!commands.length) return undefined;
  const names = [...shellNames(commands)];
  const has = (id: string) => names.find(([, c]) => c.id === id)?.[0];
  const search = has("org.statewalker.search/search");
  const doc = has(READ_DOCUMENT);
  return [
    "Shell: the application's commands run in `bash` too, by the end of their id (`system.files/move` is `files-move`), and answer JSON. Use it when an answer needs several of them, or a part of a long answer: one line of the shell costs one step, and only what it prints is read.",
    "- `<command> --help` tells its arguments: `<command> <required> --option value`, or one JSON object. Files are paths (`/project/file`, `./file`) or resource:// URIs.",
    ...(doc
      ? [
          `- \`${DOC_TEXT} <file>...\` writes PDF, Word, Excel and other documents as Markdown. Split its tables with \`awk -F'[|]'\`: a bare \`|\` is read wrongly here.`,
        ]
      : []),
    ...(search && doc
      ? [
          `- For example: \`${search} "late fees" --limit 5 | jq -r '.results[].uri' | ${DOC_TEXT} | grep -i -n penalty\``,
        ]
      : []),
    "- A command that changes something the user is asked about is refused there: call it as a tool.",
  ].join("\n");
}
