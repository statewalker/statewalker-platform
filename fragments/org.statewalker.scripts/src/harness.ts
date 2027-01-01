// The main module of the Worker a script runs in, as source: the Worker Loader takes text. It
// imports a script's file within the call, never before (a script may use what a call brings while
// its module loads), sends what the script writes to the console to the host as it comes, and turns
// the answer and a thrown error into plain text.

import { MAX_ANSWER, MAX_BLOB, MAX_BODY, MAX_LINE, MAX_LOG, MOST_LINES } from "./api.js";
import type { SourceAsk } from "./sources.js";
import { STEPS_MODULE } from "./steps.js";

export const HARNESS_MODULE = "harness.js";
/** The bundle's module: `scripts`, by file, each a function importing it. */
export const SCRIPTS_MODULE = "scripts.js";

/** The function that tells where the module is. */
export const WHERE = "statewalkerScriptsAreHere";

/** The bundle, telling its places: a stack names it also where a module has no name of its own (a
 * tab's have blob: URLs), and `placed`, a stack and the line it is from, tells how many lines the
 * host put before it. A function says it, called from the module's own code: a host that bundles the
 * module into another moves the functions before the rest, and its stack has a frame of both parts. */
export const located = (code: string): string =>
  `${code}\nexport const placed = { stack: ${WHERE}(), line: ${code.split("\n").length + 1} }; function ${WHERE}() { return new Error().stack; }\n//# sourceURL=${SCRIPTS_MODULE}\n`;

/** What a run answers its host. */
export interface Outcome {
  /** What a page answered; `answer` then tells of it. */
  response?: ScriptResponse;
  /** The data file it made; `answer` then tells of it. */
  made?: Uint8Array;
  /** The answer as JSON; absent for none. */
  answer?: string;
  error?: {
    name?: string;
    message: string;
    stack?: string;
    placed?: { stack?: string; line: number };
  };
}

/** A request to a script that is a page, and its answer, as values. */
export interface ScriptRequest {
  url: string;
  method: string;
  headers: [name: string, value: string][];
  body?: Uint8Array;
}
export interface ScriptResponse {
  status: number;
  headers: [name: string, value: string][];
  body: Uint8Array;
}

/** What a run may call of its host. */
export interface RunCalls {
  /** What it wrote, and how many lines past the most a log may keep it left out. */
  log(lines: { at: number; level: string; text: string }[], dropped: number): Promise<void>;
  /** The project's data: its answer, or why it was refused. As values: an error thrown over RPC is
   * logged by the hosts it passes. */
  data(ask: DataAsk): Promise<Answered>;
  /** The platform beyond it: the project's files and the commands granted. */
  platform(ask: PlatformAsk): Promise<Answered>;
}
export type Answered = ({ value: unknown } | { refused: string }) & {
  /** The files of the project that a command it ran was told to write. */
  wrote?: string[];
};

/** What a script asks of the platform (platform.ts): a path in the project, or a command's id. */
export type PlatformAsk =
  | ["read" | "delete" | "list", path: string]
  | ["write", path: string, bytes: Uint8Array]
  | ["run", command: string, input?: unknown]
  | ["source", name: string, ask: SourceAsk]
  | ["ai", ask: AiAsk];

/** Without the model. */
export type ActAsk = Exclude<PlatformAsk, ["ai", AiAsk]>;

/** What a script asks of the owner's model (ai.ts), as it wrote it. */
export type AiAsk = ["text" | "data" | "ask" | "extract", ...unknown[]];

/** The project's variables as a run gets them. */
export interface Given {
  values: Record<string, string>;
  /** Those of `values` that are secrets: they are taken out of the log, the answer and the error. */
  secrets: string[];
  /** The secrets that are not given, for the script's files do not write their names. */
  withheld: string[];
}

/** What a script asks of the project's data (data.ts), by the function's name there. */
export type DataAsk =
  | ["batch", statements: [sql: string, ...values: unknown[]][]]
  | ["blobs", prefix?: string]
  | ["getBlob" | "deleteBlob", key: string]
  | ["putBlob", key: string, bytes: Uint8Array];

/** The entrypoint's methods. */
export interface Harness {
  /** Calls the script with `input` (JSON), or with `request`, which it answers with a `Response`.
   * `makes`: what it answers is a data file. */
  run(
    file: string,
    input: string | undefined,
    calls: RunCalls,
    given: Given,
    request?: ScriptRequest,
    makes?: boolean,
  ): Promise<Outcome>;
  /** Ends a run given up, where its steps are counted: its next step throws, and so does each
   * after it. */
  end(): Promise<void>;
}

/** The most of an error's stack that is kept, in characters. */
export const MAX_STACK = 20_000;

/** What a script is given and how what it answers is read, as source: the same in a loaded Worker and
 * in the application that runs without the platform (standalone/worker.ts). */
const CONTEXT = `const responseOf = async (value, file) => {
  if (!(value instanceof Response))
    throw new Error(file + " answered " + (value === null ? "null" : typeof value) + ", not a Response, which a page answers");
  const body = new Uint8Array(await value.arrayBuffer());
  if (body.length > ${MAX_BODY})
    throw new Error("The answer is too long: " + body.length + " bytes, at most ${MAX_BODY}");
  const { status } = value;
  return {
    response: { status, headers: [...value.headers], body },
    answer: JSON.stringify({ status, type: value.headers.get("content-type") ?? undefined, bytes: body.length }),
  };
};
const isBytes = (value) => typeof value === "string" || value instanceof ArrayBuffer || ArrayBuffer.isView(value) || value instanceof Blob || value instanceof Response;
const madeOf = async (value, file) => {
  if (value === undefined) throw new Error(file + " answered nothing: what it answers is the data");
  if (value instanceof Response && !value.ok) throw new Error(file + " answered a Response of status " + value.status);
  const whole = value instanceof Response ? value : new Response(isBytes(value) ? value : JSON.stringify(value));
  const made = new Uint8Array(await whole.arrayBuffer());
  if (made.length > ${MAX_BLOB}) throw new Error("The data is too long: " + made.length + " bytes, at most ${MAX_BLOB}");
  return { made, answer: JSON.stringify({ bytes: made.length }) };
};
/** What a script is given beside its input. A refusal is thrown anew here, at the script's place. */
const contextOf = (calls, { values, withheld }) => {
  const asking = (to) => async (...what) => {
    const { value, refused } = await calls[to](what);
    if (refused !== undefined) throw new Error(refused);
    return value;
  };
  const ask = asking("data");
  const act = asking("platform");
  const sql = async (statement, ...values) => {
    const text = typeof statement === "string" ? statement : statement.join("?");
    return (await ask("batch", [[text, ...values]]))[0];
  };
  sql.batch = async (statements) =>
    await ask("batch", statements.map((s) => (typeof s === "string" ? [s] : s)));
  const bytesOf = async (value) => {
    if (!isBytes(value)) throw new Error("A blob or a file is a text, bytes, a Blob or a Response: use JSON.stringify for anything else");
    return new Uint8Array(await (value instanceof Response ? value : new Response(value)).arrayBuffer());
  };
  const blobs = {
    get: async (key) => {
      const bytes = await ask("getBlob", key);
      return bytes ? new Response(bytes) : undefined;
    },
    put: async (key, value) => void (await ask("putBlob", key, await bytesOf(value))),
    delete: async (key) => await ask("deleteBlob", key),
    list: async (prefix) => await ask("blobs", prefix),
  };
  const filesBy = (act) => ({
    read: async (path) => {
      const bytes = await act("read", path);
      return bytes ? new Response(bytes) : undefined;
    },
    write: async (path, value) => void (await act("write", path, await bytesOf(value))),
    delete: async (path) => await act("delete", path),
    list: async (folder = "") => await act("list", folder),
  });
  const files = filesBy(act);
  const sourceOf = (name) => {
    const on = (...what) => act("source", name, what);
    return {
      ...filesBy(on),
      // each part is a value, marked as the database marks one
      sql: async (statement, ...values) =>
        await on("sql", typeof statement === "string" ? statement : [...statement], values),
      fetch: async (path = "", init = {}) => {
        const { method, headers, body } = new Request("http://source/", init);
        const { status, headers: told, body: bytes } = await on("fetch", {
          url: String(path), method, headers: [...headers],
          ...(body && { body: new Uint8Array(await new Response(body).arrayBuffer()) }),
        });
        const none = method === "HEAD" || [101, 204, 205, 304].includes(status);
        return new Response(none ? null : bytes, { status, headers: told });
      },
    };
  };
  const sources = new Proxy({}, { get: (_, name) => (typeof name === "string" ? sourceOf(name) : undefined) });
  const call = async (command, input) => await act("run", command, input);
  // as JSON: what a script gives may be more than another Worker takes
  const think = async (...what) => await act("ai", JSON.parse(JSON.stringify(what)));
  const ai = {
    text: async (prompt, options) => await think("text", prompt, options ?? {}),
    data: async (prompt, schema, options) => await think("data", prompt, schema, options ?? {}),
    ask: async (about, question) => await think("ask", about, question),
    extract: async (files, fields, options) => {
      for (let going = false; ; going = true) {
        // a few documents at a time: each request is counted before the next
        const got = await think("extract", files, fields, options ?? {}, going);
        if (!got.more) return got;
      }
    },
  };
  const vars = { ...values };
  for (const name of withheld)
    Object.defineProperty(vars, name, {
      get() {
        throw new Error("The secret " + name + " is given only to a script whose files write its name");
      },
    });
  return { sql, blobs, files, call, vars: Object.freeze(vars), sources, ai };
};
`;

/** It, as a module of its own. */
export const contextModule = (): string => `${CONTEXT}export { contextOf, madeOf, responseOf };\n`;

/** `counted`: the bundle counts its steps, anew for each run. */
export const harness = (
  counted: boolean,
): string => `import { WorkerEntrypoint } from "cloudflare:workers";
${counted ? `import { end, reset } from "./${STEPS_MODULE}";` : "const reset = () => {}, end = reset;"}
const short = (text, max) => (text.length > max ? text.slice(0, max) + "…" : text);
const plain = (key, value) =>
  typeof value === "bigint" ? String(value)
  : value instanceof Error ? { name: value.name, message: value.message }
  : value instanceof Map ? Object.fromEntries(value)
  : value instanceof Set ? [...value]
  : ArrayBuffer.isView(value) || value instanceof ArrayBuffer ? value.byteLength + " bytes"
  : value;
/** A stack whose frames name their module by a name: Bun's have the whole of it, as a data: address. */
const framed = (stack) => String(stack ?? "").replace(/data:[^,\\s]*,[^:)\\s]*/g, "loaded.js");
const text = (value) => {
  if (typeof value === "string") return value;
  if (value instanceof Error) return framed(value.stack) || String(value);
  try {
    return JSON.stringify(value, plain) ?? String(value);
  } catch {
    return String(value);
  }
};
/** The run the console writes to: a Worker has one at a time. */
let write = () => {};
/** Takes the run's secrets out of a text. */
let hide = (text) => text;
const hiding = ({ values, secrets }) => {
  const forms = secrets.flatMap((name) => [values[name], JSON.stringify(values[name]).slice(1, -1)]);
  forms.sort((a, b) => b.length - a.length);
  return (text) => forms.reduce((t, form) => t.replaceAll(form, "•••"), text);
};
const shown = (key, value) => {
  const it = plain(key, value);
  if (typeof it !== "string" && typeof it !== "number") return it;
  const told = hide(String(it));
  return told === String(it) ? it : told;
};
for (const [method, level] of Object.entries({ log: "info", info: "info", debug: "debug", trace: "debug", dir: "info", warn: "warn", error: "error" }))
  console[method] = (...values) => write(level, values.map(text).join(" "));
const answerOf = async (value) => {
  if (value === undefined) return {};
  if (value instanceof Response)
    value = { status: value.status, headers: Object.fromEntries(value.headers), body: await value.text() };
  const json = JSON.stringify(value, shown);
  // a secret that is the name of a field
  const answer = json === undefined || hide(json) === json ? json : JSON.stringify(hide(json));
  if (answer === undefined) return { answer: JSON.stringify(String(value)) };
  if (answer.length > ${MAX_ANSWER})
    throw new Error("The answer is too long: " + answer.length + " characters, at most ${MAX_ANSWER}");
  return { answer };
};
/** An error as plain text: its message, and the frames of its stack without it. */
const errorOf = (e, placed) => {
  const { name, message, stack } = e instanceof Error ? e : { message: text(e) };
  const said = String(message);
  const frames = framed(stack);
  const at = said ? frames.indexOf(said) : -1;
  return {
    ...(name !== undefined && { name: short(hide(String(name)), 200) }),
    message: short(hide(said), ${MAX_LINE}),
    ...(frames && { stack: short(hide(at < 0 ? frames : frames.slice(at + said.length)), ${MAX_STACK}) }),
    placed: placed && { ...placed, stack: framed(placed.stack) },
  };
};
${CONTEXT}export default class extends WorkerEntrypoint {
  end() {
    end();
  }
  async run(file, input, calls, given, request, makes) {
    reset();
    hide = hiding(given);
    const lines = [];
    let written = 0;
    let size = 0;
    let dropped = 0;
    let sending;
    // what the host did not take is lost, and the run goes on
    const tell = async (some, more) => {
      try {
        await calls.log(some, more);
      } catch {}
    };
    const send = async () => {
      while (lines.length || dropped) {
        const more = dropped;
        dropped = 0;
        // by parts that a message holds
        await tell(lines.splice(0, 500), more);
      }
      sending = undefined;
    };
    write = (level, line) => {
      const text = written++ < ${MOST_LINES} && size < ${MAX_LOG} && short(hide(line), ${MAX_LINE});
      if (typeof text === "string") {
        size += text.length;
        lines.push({ at: Date.now(), level, text });
      } else dropped++;
      sending ??= send();
    };
    let outcome;
    let placed;
    try {
      const { scripts, placed: at } = await import("./${SCRIPTS_MODULE}");
      placed = at;
      const { default: script } = await scripts[file]();
      if (typeof script !== "function") throw new Error("The default export of " + file + " is not a function");
      if (request) {
        const { url, ...init } = request;
        outcome = await responseOf(await script(new Request(url, init), contextOf(calls, given)), file);
      } else {
        const answer = await script(input === undefined ? undefined : JSON.parse(input), contextOf(calls, given));
        outcome = await (makes ? madeOf(answer, file) : answerOf(answer));
      }
    } catch (e) {
      outcome = { error: errorOf(e, placed) };
    }
    // the log is whole before the run ends
    while (sending) await sending;
    write = () => {};
    return outcome;
  }
}
`;
