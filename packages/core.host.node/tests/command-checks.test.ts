// How the app runtime runs a command (ADR fragment-declaration-api, points 9 and 10;
// statewalker/statewalker-root#1005), on every path a command is run by: the JSON API, MCP, an
// http-exposed command and a view's action.
// - its input is checked before it runs: `invalid-input`, with `data.problems`, each problem told
//   by its property's `description`, under the runtime's `error.invalid-input` text;
// - a declared error (`fail`) is answered `{ code, message, data }`, its message the fragment's
//   `error.<code>` text, the error schema's `description` by default, `data`'s fields filled in;
// - anything else is `internal`: a generic message, the details only in the log;
// - its result is checked against `output`: a mismatch is `internal`, logged;
// - a nested command's failure keeps its code only if the outer command declares it, with a
//   schema its data fits; otherwise it is `internal`.

import { Subscriber } from "@statewalker/core.host/testing";
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  FailedCommands,
  fail,
  type JsonSchema,
  newCatalog,
  provide,
  StorageError,
  Texts,
  toolName,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { afterEach, expect, test, vi } from "vitest";
import { localHost } from "../src/index.js";

const ID = "org.example.checks";

const TooMany: JsonSchema = {
  type: "object",
  description: "At most {max} notes",
  properties: { max: { type: "integer" } },
  required: ["max"],
  additionalProperties: false,
};

const Note = commandToken(`${ID}/note`, {
  title: "Note",
  expose: ["agent", "mcp", "http"],
  input: {
    type: "object",
    properties: {
      text: { type: "string", maxLength: 10, description: "The note (at most 10 characters)" },
    },
    required: ["text"],
    additionalProperties: false,
  },
  output: {
    type: "object",
    properties: { ok: { type: "boolean" } },
    required: ["ok"],
    additionalProperties: false,
  },
  errors: { "too-many": TooMany },
});

/** Runs Note, and declares Note's error. */
const Outer = commandToken(`${ID}/outer`, {
  title: "Outer",
  input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  output: { type: "object" },
  errors: { "too-many": TooMany },
});

/** Runs Note, and declares none of its errors. */
const Bare = commandToken(`${ID}/bare`, {
  title: "Bare",
  input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  output: { type: "object" },
  errors: { other: { type: "object", description: "Another failure" } },
});

/** Runs Note, and declares its error with another schema. */
const Mismatched = commandToken(`${ID}/mismatched`, {
  title: "Mismatched",
  input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  output: { type: "object" },
  errors: {
    "too-many": {
      type: "object",
      description: "Too many",
      properties: { limit: { type: "integer" } },
      required: ["limit"],
    },
  },
});

/** A command that declares neither an output nor errors: its throws are `internal` too (the
 * old API's exception went with it, statewalker/statewalker-root#1014). */
const Plain = commandToken(`${ID}/plain`, {
  title: "Plain",
  input: s.json<{ text?: string }>({ type: "object" }),
});

const SECRET = "the secret at /etc/runtime-key";

/** Runs Note and answers the message it failed with, as a view that keeps it would. */
const Keep = commandToken(`${ID}/keep`, {
  title: "Keep",
  input: { type: "object", properties: { text: { type: "string" } } },
  output: { type: "string" },
});

/** Answers what its caller failed to run lately. */
const Failures = commandToken(`${ID}/failures`, {
  title: "Failures",
  input: { type: "object", properties: { clear: { type: "boolean" } } },
  output: { type: "array" },
});

/** The runtime's text of a folder the browser asks for again. */
const ACCESS = "The browser asks for access to this folder again: Reconnect it in the explorer";

const NOTES_VIEW = `${ID}/notes`;
const ShowNotes = commandToken(`${ID}/show`, {
  title: "Notes",
  input: { type: "object" },
  output: { type: "object", properties: { surfaceId: { type: "string" } } },
});

const checks = defineFragment({
  id: ID,
  contributes: [
    command(Note, async (_ctx, { text }) => {
      if (text === "full") fail(Note, "too-many", { max: 3 });
      if (text === "wrong") fail(Note, "too-many", { max: "three" } as never);
      if (text === "boom") throw new Error(SECRET);
      if (text === "away") throw new StorageError("access", "The folder asks for access");
      if (text === "odd") return { ok: "yes" } as never;
      return { ok: true };
    }),
    command(Outer, async (ctx, args) => ctx.runtime.run(Note, args as { text: string })),
    command(Bare, async (ctx, args) => ctx.runtime.run(Note, args as { text: string })),
    command(Mismatched, async (ctx, args) => ctx.runtime.run(Note, args as { text: string })),
    command(ShowNotes, async (ctx) => ({
      surfaceId: await ctx.get(Views).open({ id: NOTES_VIEW, type: NOTES_VIEW }),
    })),
    command(Keep, async (ctx, args) =>
      ctx.runtime.run(Note, args as { text: string }).then(
        () => "",
        (e: Error) => e.message,
      ),
    ),
    command(Failures, async ({ workspace, caller }, { clear }: { clear?: boolean }) => {
      const failed = workspace.require(FailedCommands);
      if (clear) failed.clear({ caller });
      return failed.list({ caller });
    }),
    command(Plain, async (_ctx, { text }) => {
      throw new Error(`Plain says ${text}`);
    }),
    viewType({
      type: NOTES_VIEW,
      title: "Notes",
      fields: ["text"],
      data: ["said"],
      async load(object) {
        object.data.said ??= "";
        object.fields.text ??= "";
      },
      components: () => [],
      actions: {
        async note({ object, ctx }) {
          await ctx.runtime.run(Note, { text: String(object.fields.text) });
        },
      },
    }),
  ],
});

/** The interface language's texts, as system.l10n gives them: French where it has a text. */
const FRENCH: Record<string, Record<string, string>> = {
  [ID]: { "error.too-many": "Pas plus de {max} notes" },
  runtime: {
    "error.invalid-input": "Arguments refusés : {problems}",
    "error.internal.told": "{title} : une erreur est survenue : {reason}",
  },
};
const french = defineFragment({
  id: "org.example.french",
  contributes: [
    provide(Texts, {
      level: "workspace",
      create: () => ({
        async translator(namespace: string) {
          return (key: string, english: string, params?: Readonly<Record<string, unknown>>) =>
            (FRENCH[namespace]?.[key] ?? english).replace(/\{(\w+)\}/g, (m, k: string) =>
              params && k in params ? String(params[k]) : m,
            );
        },
      }),
    }),
  ],
});

async function setUp(fragments = [checks]) {
  const app: Application = {
    id: "org.example.app.checks",
    version: "1.0.0",
    fragments: fragments.map((f) => f.id),
  };
  const h = localHost(newCatalog([app], fragments));
  const RT = "alice/checks";
  const token = await h.login("alice");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  /** A runtime method through the edge: its status and body. */
  const api = async (method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    return { status: res.status, body: (await res.json()) as { value?: unknown; error?: unknown } };
  };
  /** A runtime method at the runtime's entry, as the edge calls it: the reply with the failure. */
  const entry = (method: string, ...args: unknown[]) =>
    h.api("runtime", RT, "entry", token, RT, method, args) as Promise<{
      value?: unknown;
      status?: number;
      error?: string;
      failure?: { code: string; message: string; data?: unknown };
    }>;
  return { h, RT, token, api, entry };
}

let logged: ReturnType<typeof vi.spyOn>;
const quiet = () => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
};
afterEach(() => logged?.mockRestore());

const refusedLong = {
  status: 400,
  error: "Invalid arguments: text: The note (at most 10 characters)",
  failure: {
    code: "invalid-input",
    message: "Invalid arguments: text: The note (at most 10 characters)",
    data: { problems: [{ at: "/text", message: expect.any(String) }] },
  },
};

test("an input over its limits is refused on every path, each problem told by its description", async () => {
  const { api, entry, h, RT } = await setUp();
  const long = { text: "x".repeat(11) };
  // the JSON API, an http-exposed command, MCP
  expect(await entry("run", Note.id, long)).toEqual(refusedLong);
  expect(await entry("httpCommand", Note.id, long)).toEqual(refusedLong);
  expect(await entry("tool", toolName(Note.id), long)).toEqual(refusedLong);
  // a property it does not declare; a missing one (told by the validator)
  expect((await entry("run", Note.id, { text: "a", more: 1 })).failure?.code).toBe("invalid-input");
  expect((await entry("run", Note.id, {})).failure).toMatchObject({
    code: "invalid-input",
    data: { problems: [{ at: "/" }] },
  });
  // through the edge: its status and its message
  expect(await api("run", Note.id, long)).toMatchObject({ status: 400 });
  // a view's action: refused, with the same message
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = (await entry("run", ShowNotes.id, {})).value as { surfaceId: string };
  await tab.until(() => tab.model(surfaceId));
  await tab.write(surfaceId, "/text", "x".repeat(11));
  expect(await tab.act(surfaceId, "note")).toEqual({
    ok: false,
    error: expect.stringContaining("The note (at most 10 characters)"),
  });
  await tab.write(surfaceId, "/text", "short");
  expect(await tab.act(surfaceId, "note")).toEqual({ ok: true });
}, 60_000);

// without the interface language's texts (system.l10n), the message is the error schema's
// description, its data's fields filled in
test("a declared error is answered with its code, its data and its message", async () => {
  const { entry } = await setUp();
  expect(await entry("run", Note.id, { text: "full" })).toEqual({
    status: 422,
    error: "At most 3 notes",
    failure: { code: "too-many", message: "At most 3 notes", data: { max: 3 } },
  });
  expect((await entry("tool", toolName(Note.id), { text: "full" })).failure).toEqual({
    code: "too-many",
    message: "At most 3 notes",
    data: { max: 3 },
  });
}, 60_000);

test("in the interface language: a declared error's text, and the runtime's own", async () => {
  quiet();
  const { entry } = await setUp([checks, french]);
  expect((await entry("run", Note.id, { text: "full" })).failure).toEqual({
    code: "too-many",
    message: "Pas plus de 3 notes",
    data: { max: 3 },
  });
  expect((await entry("run", Note.id, { text: "x".repeat(11) })).failure?.message).toBe(
    "Arguments refusés : text: The note (at most 10 characters)",
  );
  expect((await entry("run", Note.id, { text: "boom" })).failure?.message).toBe(
    "Note : une erreur est survenue : the secret at …/runtime-key",
  );
}, 60_000);

/** A token of `user`, whom the runtime is shared with at `level`. */
async function member(h: ReturnType<typeof localHost>, RT: string, user: string, level: string) {
  const token = await h.login(user);
  await h.api("runtime", RT, "share", user, level);
  return (method: string, ...args: unknown[]) =>
    h.api("runtime", RT, "entry", token, RT, method, args) as ReturnType<
      Awaited<ReturnType<typeof setUp>>["entry"]
    >;
}

test("an undeclared throw is internal: the command and a reference, the log has the rest", async () => {
  quiet();
  const { h, RT, api, entry } = await setUp();
  const bob = await member(h, RT, "bob", "editor");
  const { status, failure } = await bob("run", Note.id, { text: "boom" });
  expect(status).toBe(500);
  const ref = (failure?.data as { ref?: string } | undefined)?.ref;
  expect(failure).toEqual({
    code: "internal",
    message: `Something went wrong in "Note". The server's log has the details under ${ref}`,
    data: { ref },
  });
  const log = () => logged.mock.calls.flat().map(String).join("\n");
  expect(log()).toContain(SECRET);
  expect(log()).toContain(`(${ref})`);
  // who administers the runtime is told why, without the host's path
  const edge = await api("run", Note.id, { text: "boom" });
  expect(edge.status).toBe(500);
  expect(JSON.stringify(edge.body)).toContain(": the secret at …/runtime-key");
  expect(JSON.stringify(edge.body)).not.toContain("/etc");
  // but not over MCP, nor an agent of theirs: a model reads that
  const tool = await entry("tool", toolName(Note.id), { text: "boom" });
  expect(tool.failure?.message).toContain("The server's log has the details");
  // nor a view that everybody sees
  expect((await entry("run", Keep.id, { text: "boom" })).value).toMatch(/^Something.*server's log/);
  // a nested command's failure is the outer's, with the reason and the reference it had
  const nested = await entry("run", Bare.id, { text: "boom" });
  expect(nested.failure?.message).toContain(
    'Something went wrong in "Bare": the secret at …/runtime-key',
  );
  // a declared code with data its schema refuses is not the declared error
  expect((await entry("run", Note.id, { text: "wrong" })).failure?.code).toBe("internal");
}, 60_000);

test("a storage's refusal is told in its words, through a nested command too", async () => {
  quiet();
  const { h, RT } = await setUp();
  const bob = await member(h, RT, "bob", "editor");
  for (const id of [Note.id, Bare.id]) {
    const { status, failure } = await bob("run", id, { text: "away" });
    expect(status).toBe(422);
    expect(failure).toEqual({
      code: "storage-refused",
      message: ACCESS,
      data: { reason: "access" },
    });
  }
}, 60_000);

test("what a member's commands failed of is kept for that member, until they clear it", async () => {
  quiet();
  const { h, RT, entry } = await setUp();
  const bob = await member(h, RT, "bob", "editor");
  await bob("run", Note.id, { text: "full" }); // a declared error is no fault
  await bob("run", Note.id, { text: "boom" });
  await bob("run", Bare.id, { text: "away" });
  await bob("run", Note.id, { text: "boom" }); // again: listed once
  expect((await bob("run", Failures.id, {})).value).toMatchObject([
    { command: Note.id, title: "Note", message: expect.stringContaining("Something went wrong") },
    { command: Bare.id, title: "Bare", message: ACCESS },
  ]);
  // one that another command handles reached nobody
  await entry("run", Keep.id, { text: "boom" });
  expect((await entry("run", Failures.id, {})).value).toEqual([]);
  expect((await bob("run", Failures.id, { clear: true })).value).toEqual([]);
}, 60_000);

test("a result that does not fit its output is internal, and logged", async () => {
  quiet();
  const { entry } = await setUp();
  expect((await entry("run", Note.id, { text: "odd" })).failure).toMatchObject({
    code: "internal",
    message: expect.stringMatching(/^Something went wrong in "Note"/),
  });
  expect(logged.mock.calls.flat().map(String).join("\n")).toContain(Note.id);
  expect((await entry("run", Note.id, { text: "fine" })).value).toEqual({ ok: true });
}, 60_000);

test("a nested failure keeps its code only if the outer command declares it, with its data", async () => {
  quiet();
  const { entry } = await setUp();
  // declared by the outer command, with the same schema: it passes, in the outer's words
  expect((await entry("run", Outer.id, { text: "full" })).failure).toEqual({
    code: "too-many",
    message: "At most 3 notes",
    data: { max: 3 },
  });
  // not declared by it, or declared with a schema its data does not fit: internal
  expect((await entry("run", Bare.id, { text: "full" })).failure?.code).toBe("internal");
  expect((await entry("run", Mismatched.id, { text: "full" })).failure?.code).toBe("internal");
  // the inner command's refused input is the outer's bug: internal
  expect((await entry("run", Outer.id, { text: "x".repeat(11) })).failure?.code).toBe("internal");
  expect((await entry("run", Outer.id, { text: "fine" })).value).toEqual({ ok: true });
}, 60_000);

test("a command with no declared contract is checked the same: its throw is internal", async () => {
  quiet();
  const { entry } = await setUp();
  expect(await entry("run", Plain.id, { text: "hi" })).toMatchObject({
    status: 500,
    failure: {
      code: "internal",
      message: expect.stringContaining('Something went wrong in "Plain": Plain says hi'),
    },
  });
  expect(logged.mock.calls.flat().map(String).join("\n")).toContain("Plain says hi");
}, 60_000);
