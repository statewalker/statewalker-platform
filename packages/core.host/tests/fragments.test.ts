// The runtime's fragments for the commands that install them (`Fragments`,
// statewalker/statewalker-root#966): exactly the releases it is given, as one change, each with
// where it came from; the owner's own token alone; what it was before an update kept for a rollback.
// Over a stand-in for the supervisor, which starts the runtime again on its new code.

import { DatabaseSync } from "node:sqlite";
import {
  type AnyFragment,
  type Application,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  Fragments,
  type HostFragment,
  newCatalog,
  provide,
  type ReleaseToInstall,
  Settings,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { asAgent, issueToken } from "@statewalker/core.sdk/access/tokens";
import {
  archiveFile,
  archiveFiles,
  type BuiltArchive,
  fragmentManifest,
} from "@statewalker/core.sdk/archive";
import { s } from "@statewalker/core.sdk/schema";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { type ArchiveEntry, ArchiveStoreCell, type Repository, RuntimeCell } from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: a reply's value is any JSON
type Json = any;

const keys = generateKeypair();
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const [AUTH_PUBLIC_KEY, secret] = [hex(keys.publicKey), hex(keys.secretKey)];
const [alice, bob] = [issueToken(secret, "alice"), issueToken(secret, "bob")];
const RT = "alice/app";

// open to every member and agent, so that what refuses them is the adapter, not the command
const json = s.json<Record<string, unknown>>({ type: "object" });
const Do = commandToken("org.example.host/do", {
  title: "Do",
  access: "read",
  expose: ["agent"],
  input: json,
  output: s.json<unknown>({}),
});
const refused = ({ message, status }: AuthError) => ({ message, status: status ?? 500 });
const host = {
  ...defineFragment({
    id: "org.example.host",
    title: "Host",
    settings: { colour: "red" },
    contributes: [
      command(Do, async (ctx, { op, args = [] }) => {
        // biome-ignore lint/suspicious/noExplicitAny: whichever method the test names
        const api = ctx.get(Fragments) as any;
        if (op === "setting") return await ctx.get(Settings).resolve("org.example.host/colour");
        // as a builder calls it, for nobody
        if (op === "follow") return await api.install((args as never[])[0] as never).catch(refused);
        if (typeof api[op as string] !== "function") return api[op as string];
        try {
          return (await api[op as string](...(args as unknown[]), { caller: ctx.caller })) ?? null;
        } catch (e) {
          if (e instanceof AuthError && op !== "install") throw e;
          return refused(e as AuthError);
        }
      }),
    ],
  }),
  version: "3.0.0",
} as AnyFragment;
const app: Application = { id: "org.example.app", version: "1.0.0", fragments: [host.id] };

const Said = adapterToken<string>("org.example.b/said");
/** What the archives' code defines, as the supervisor would load it. */
const definitions: Record<string, AnyFragment> = {
  "org.example.a": defineFragment({ id: "org.example.a", title: "A", requires: [Said] }),
  "org.example.b": defineFragment({
    id: "org.example.b",
    title: "B",
    contributes: [provide(Said, { level: "workspace", create: () => "said" })],
  }),
};
/** An application: its views, its defaults, and what it brings. */
definitions["org.example.suite"] = defineFragment({
  id: "org.example.suite",
  title: "Suite",
  application: {
    layout: [{ command: "org.example.host/do", zone: "side" }],
    settings: { "org.example.host/colour": "blue" },
  },
});
async function release(
  id: string,
  version: string,
  dataVersion = 1,
  code = `export default "${id}@${version}";`,
): Promise<ReleaseToInstall> {
  const runtime = await archiveFile("runtime", { code, imports: [], optional: [] });
  const facts = { id, server: true };
  const archive: BuiltArchive = {
    manifest: fragmentManifest({
      pkg: { name: id, version, statewalker: { dataVersion } },
      facts,
      files: archiveFiles(facts, { runtime }),
    }),
    files: { "runtime.js": code },
  };
  return {
    archive,
    origin: { repository: "https://example.org/r", commit: version, manifest: "m" },
  };
}

function storage() {
  const db = new DatabaseSync(":memory:");
  const exec = (query: string, ...bindings: unknown[]) => {
    const rows = db.prepare(query).all(...(bindings as never[]));
    return { toArray: () => rows as Record<string, unknown>[] };
  };
  return { sql: { exec }, transactionSync: <T>(f: () => T) => f() } as never;
}

async function setUp({ supervised = true } = {}) {
  const kept = storage();
  const store = new ArchiveStoreCell(storage());
  const stub = (cell?: object) => ({
    getByName: () => ({
      call: async (method: string, args: unknown[]) =>
        // biome-ignore lint/suspicious/noExplicitAny: a stand-in for any object
        structuredClone(await (cell as any)?.[method]?.(...args)),
    }),
  });
  const env = {
    AUTH_PUBLIC_KEY,
    PROFILE: stub({ hostTrusts: () => true }),
    FRAGMENT: stub(),
    STORE: stub(store),
  } as never;
  let wanted: Repository | undefined;
  const start = (loaded: string[]) =>
    new RuntimeCell(
      kept,
      env,
      newCatalog([app], [host, ...loaded.map((id) => definitions[id] as AnyFragment)]),
      undefined,
      supervised
        ? {
            reload: async (r) => {
              wanted = structuredClone(r);
            },
            apply: async () => {},
          }
        : undefined,
    );
  let cell = start([]);
  let running: string[] = [];
  /** The host stops before the code asked for starts, and wakes on the code it had. */
  const crash = async (token: string, op: string, ...args: unknown[]) => {
    await cell.entry(token, RT, "run", [Do.id, { op, args }]);
    wanted = undefined;
    cell = start(running);
  };
  /** A call while others run: the code it asked for, which waits for their end. */
  const during = async (token: string, op: string, ...args: unknown[]) => {
    await cell.entry(token, RT, "run", [Do.id, { op, args }]);
    return wanted;
  };
  /** A call as the supervisor makes it: the new code starts once it returned; `first`: one asked
   * for before, whose start was under way. */
  const run = async (token: string, op: string, ...args: unknown[]) => {
    const reply = (await cell.entry(token, RT, "run", [Do.id, { op, args }])) as Json;
    return started(reply);
  };
  const started = async (reply: Json = {}, first?: Repository) => {
    wanted = first ?? wanted;
    while (wanted) {
      const now = wanted;
      running = Object.keys(now.resolved);
      cell = start(running);
      wanted = undefined;
      try {
        await cell.settle(now);
      } catch (e) {
        running = Object.keys((wanted as Repository | undefined)?.resolved ?? {});
        cell = start(running);
        wanted = undefined;
        return { error: (e as Error).message };
      }
    }
    return reply.value?.message
      ? { error: reply.value.message, status: reply.value.status }
      : (reply as Json);
  };
  /** Settles as the supervisor does (core.host.workerd runtime-supervisor.ts `#settle`), from the code
   * of `now`: a commit in `broken` does not load; `first`: a start that was under way. Which commits'
   * code it tried, and what went wrong. */
  const supervise = async (id: string, now: Repository, broken: string[], first?: Repository) => {
    wanted = first ?? wanted;
    const tried: (string | undefined)[] = [];
    let error: unknown;
    let repository = now;
    for (let i = 0; wanted && i < 4; i++) {
      const previous = repository;
      repository = wanted;
      wanted = undefined;
      const commit = repository.resolved[id]?.origin?.commit;
      tried.push(commit);
      try {
        if (commit && broken.includes(commit)) throw new Error(`${commit} does not load`);
        running = Object.keys(repository.resolved);
        cell = start(running);
        await cell.settle(repository);
      } catch (e) {
        error ??= e;
        wanted ??= previous;
      }
    }
    return { tried, error: (error as Error | undefined)?.message, waits: !!wanted, repository };
  };
  await cell.create({ id: RT, owner: "alice", application: app.id });
  const installed = async () =>
    Object.fromEntries(
      ((await run(alice, "list")).value as HostFragment[])
        .filter((f) => f.installed)
        .map((f) => [f.id, f]),
    );
  const stored = () =>
    (store.list("alice") as ArchiveEntry[]).map((a) => `${a.id}@${a.version}`).sort();
  const describe = async () => cell.describe();
  return {
    run,
    during,
    started,
    supervise,
    crash,
    describe,
    installed,
    stored,
    share: (...a: [string, never]) => cell.share(...a),
    /** Drops `key` of the change that waits. */
    forget: (key: string) =>
      cell.kv.put("pending", { ...cell.kv.get<object>("pending"), [key]: undefined }),
  };
}

test("releases are installed as one change, each with where it came from", async () => {
  const { run, installed } = await setUp();
  expect((await run(alice, "installs")).value).toBe("on");
  expect((await run(alice, "list")).value).toEqual([
    { id: host.id, title: "Host", version: "3.0.0", present: true },
  ]);
  const [a, b] = [await release("org.example.a", "1.0.0"), await release("org.example.b", "2.0.0")];
  expect((await run(alice, "install", [a, b])).error).toBeUndefined();
  expect(await installed()).toMatchObject({
    "org.example.a": {
      title: "A",
      version: "1.0.0",
      present: true,
      installed: { origin: a.origin, manifest: { id: "org.example.a" } },
    },
    "org.example.b": { version: "2.0.0", installed: { origin: b.origin } },
  });
  // what another needs stays
  expect((await run(alice, "remove", "org.example.b")).error).toMatch(
    /required by "org.example.a"/,
  );
});

test("a set that does not fit leaves everything as it was, and nothing in the store", async () => {
  const { run, installed, stored } = await setUp();
  const alone = await run(alice, "install", [await release("org.example.a", "1.0.0")]);
  expect(alone.error).toMatch(/org.example.b\/said/);
  expect(await installed()).toEqual({});
  expect(stored()).toEqual([]);

  const own = await release(host.id, "9.0.0");
  const b = await release("org.example.b", "2.0.0");
  expect((await run(alice, "install", [b, own])).error).toMatch(/host's own/);
  expect(stored()).toEqual([]);
});

test("an update keeps what it replaced, to go back to while the data allows it", async () => {
  const { run, installed, stored } = await setUp();
  const id = "org.example.b";
  for (const version of ["1.0.0", "1.1.0", "1.2.0"])
    await run(alice, "install", [await release(id, version)]);
  expect(stored()).toEqual([`${id}@1.1.0`, `${id}@1.2.0`]);
  const previous = (await installed())[id]?.installed?.previous;
  expect(previous).toMatchObject({ version: "1.1.0", origin: { commit: "1.1.0" } });

  const back = { archive: { id, hash: previous?.archive }, origin: previous?.origin };
  expect((await run(alice, "install", [back])).error).toBeUndefined();
  expect((await installed())[id]).toMatchObject({
    version: "1.1.0",
    installed: { origin: { commit: "1.1.0" }, previous: { version: "1.2.0" } },
  });

  // the data of 2.0.0 is not for older code, also once it is removed
  await run(alice, "install", [await release(id, "2.0.0", 2)]);
  const older = async () => (await run(alice, "install", [await release(id, "1.1.0")])).error;
  expect(await older()).toMatch(/cannot read the data/);
  await run(alice, "remove", id);
  expect(stored()).toEqual([]);
  expect(await older()).toMatch(/cannot read the data/);
});

test("a change that a stop of the host cut off is made on the next wake", async () => {
  const { run, crash, installed, stored } = await setUp();
  const id = "org.example.b";
  const one = await release(id, "1.0.0");
  await crash(alice, "install", [one]);
  // the first call after it asks for the code again
  await run(alice, "list");
  expect(Object.keys(await installed())).toEqual([id]);

  // the code that runs until then has the fragment still, so its archive stays
  await crash(alice, "remove", id);
  expect(stored()).toEqual([`${id}@1.0.0`]);
  await run(alice, "list");
  expect(stored()).toEqual([]);
  expect(await installed()).toEqual({});
  expect((await run(alice, "install", [one])).error).toBeUndefined();

  // removed, and installed again before its archive went
  await crash(alice, "remove", id);
  await crash(alice, "install", [one]);
  await run(alice, "list");
  expect(Object.keys(await installed())).toEqual([id]);
  expect(stored()).toEqual([`${id}@1.0.0`]);
});

test("only the owner's own token changes them", async () => {
  const { run, installed, share } = await setUp();
  await share("bob", "admin" as never);
  const b = [await release("org.example.b", "1.0.0")];
  for (const token of [bob, asAgent(alice, "assistant")]) {
    expect((await run(token, "install", b)).status).toBe(403);
    expect((await run(token, "block", "org.example.b", true)).status).toBe(403);
    expect((await run(token, "remove", host.id)).status).toBe(403);
    expect((await run(token, "list")).value).toHaveLength(1);
  }
  await run(alice, "block", "org.example.b", true);
  expect((await run(alice, "blocked")).value).toEqual(["org.example.b"]);
  expect((await run(alice, "install", b)).error).toMatch(/blocked/);
  await run(alice, "block", "org.example.b", false);
  expect((await run(alice, "install", b)).error).toBeUndefined();
  expect(Object.keys(await installed())).toEqual(["org.example.b"]);
});

/** A development build: `code` tells it from the others of its version. */
async function build(
  code: string,
  bindings: "loader"[] = [],
  repository = "resource://p/.git-dist",
): Promise<ReleaseToInstall> {
  const { archive } = await release("org.example.b", "1.0.0", 1, `export default ${code};`);
  const { manifest, files } = archive as BuiltArchive;
  const permissions = { ...manifest.permissions, enforced: { bindings } };
  return {
    archive: { manifest: { ...manifest, permissions }, files },
    origin: { repository, commit: code, manifest: "m", development: true },
  };
}

test("the owner agrees once to the builds of a repository, and to no more than they were", async () => {
  const { run, installed, stored } = await setUp();
  const id = "org.example.b";
  const now = async () => (await installed())[id]?.installed;
  const asked = [await build("1")];
  expect((await run(alice, "follow", asked)).error).toMatch(/Nobody asked for/);
  await run(alice, "install", [await release(id, "0.9.0")]);
  expect((await run(alice, "follow", asked)).error).toMatch(/Nobody asked for/);
  await run(alice, "install", asked);

  for (const code of ["2", "3"])
    expect((await run(alice, "follow", [await build(code)])).error).toBeUndefined();
  // the release before the builds is what it goes back to; no build is kept
  expect(await now()).toMatchObject({ origin: { commit: "3" }, previous: { version: "0.9.0" } });
  expect(stored()).toEqual([`${id}@0.9.0`, `${id}@1.0.0`]);

  const follow = async (r: ReleaseToInstall) => (await run(alice, "follow", [r])).error;
  expect(await follow(await build("4", ["loader"]))).toMatch(/asks the host for more now: loader/);
  expect(await follow(await build("4", [], "resource://q/.git-dist"))).toMatch(/Nobody asked/);
  const viewed = await build("4");
  const { manifest, files } = viewed.archive as BuiltArchive;
  const client = await archiveFile("client", { code: "c", imports: [], optional: [] });
  viewed.archive = {
    manifest: { ...manifest, files: [...manifest.files, client] },
    files: { ...files, "client.js": "c" },
  };
  expect(await follow(viewed)).toMatch(/for more now: views of its own/);
  expect(await now()).toMatchObject({ origin: { commit: "3" } });

  // the same code as a stable version: from now on nothing follows the builds
  const last = await build("3");
  const stable = { repository: "https://example.org/r", commit: "s", manifest: "m" };
  await run(alice, "install", [{ ...last, origin: stable }]);
  expect((await now())?.origin).toEqual(stable);
  expect(await follow(await build("4"))).toMatch(/Nobody asked/);
});

test("a build made while the one before it waits for its start takes its place", async () => {
  const { run, during, started, installed, stored } = await setUp();
  const id = "org.example.b";
  const now = async () => (await installed())[id]?.installed;
  await run(alice, "install", [await release(id, "0.9.0")]);
  await run(alice, "install", [await build("1")]);
  await during(alice, "follow", [await build("2")]);
  await during(alice, "follow", [await build("3")]);
  // anything else waits for its own turn
  await during(alice, "install", [await release("org.example.a", "1.0.0")]);
  expect(await run(alice, "follow", [await build("4")])).not.toHaveProperty("error");
  expect(await now()).toMatchObject({ origin: { commit: "4" }, previous: { version: "0.9.0" } });
  expect(stored()).toEqual([`${id}@0.9.0`, `${id}@1.0.0`]);

  // back to what runs, before the change away from it started
  await during(alice, "follow", [await build("5")]);
  await run(alice, "follow", [await build("4")]);
  expect(await now()).toMatchObject({ origin: { commit: "4" }, previous: { version: "0.9.0" } });
  expect(stored()).toEqual([`${id}@0.9.0`, `${id}@1.0.0`]);

  // the code of the one before was starting: the last one's comes next
  const five = await during(alice, "follow", [await build("5")]);
  await during(alice, "follow", [await build("6")]);
  await started({}, five);
  expect(await now()).toMatchObject({ origin: { commit: "6" }, previous: { version: "0.9.0" } });
  expect(stored()).toEqual([`${id}@0.9.0`, `${id}@1.0.0`]);
});

test("a build that does not load, made after others that wait, leaves what ran", async () => {
  const { run, during, started, supervise, installed, stored } = await setUp();
  const id = "org.example.b";
  const now = async () => (await installed())[id]?.installed;
  await run(alice, "install", [await release(id, "0.9.0")]);
  const { resolved = {} } = (await during(alice, "install", [await build("1")])) as Repository;
  const one = { owner: "alice", resolved };
  await started();

  // the code of 2 was starting when 3 took its place
  const two = (await during(alice, "follow", [await build("2")])) as Repository;
  await during(alice, "follow", [await build("3")]);
  expect(await supervise(id, one, ["3"], two)).toMatchObject({
    tried: ["2", "3", "2", "1"],
    error: "3 does not load",
    waits: false,
  });
  expect(await now()).toMatchObject({ origin: { commit: "1" }, previous: { version: "0.9.0" } });

  // an edit, and back, and one that does not load: what runs is among those it took the place of
  await during(alice, "follow", [await build("2")]);
  await during(alice, "follow", [await build("1")]);
  await during(alice, "follow", [await build("3")]);
  const { tried, repository } = await supervise(id, one, ["3"]);
  expect(tried).toEqual(["3", "1", "3", "1"]);
  // the next call has nothing left to fail with
  expect(await supervise(id, repository, ["3"])).toMatchObject({
    tried: ["1"],
    error: undefined,
    waits: false,
  });
  expect(await during(alice, "list")).toBeUndefined();
  expect(await now()).toMatchObject({ origin: { commit: "1" }, previous: { version: "0.9.0" } });
  expect(stored()).toEqual([`${id}@0.9.0`, `${id}@1.0.0`]);
});

test("what the owner changes while an install waits for its code stays changed", async () => {
  const { during, started, installed, describe, forget, share } = await setUp();
  const id = "org.example.b";
  await share("bob", "write" as never);
  await during(alice, "install", [await release(id, "1.0.0")]);
  await share("bob", null as never);
  await share("carol", "read" as never);
  await started();
  expect((await installed())[id]).toMatchObject({ version: "1.0.0" });
  expect((await describe()).access).toEqual({ carol: "read" });

  // also over a change that the release before this one stored, without what it was made from
  await during(alice, "install", [await release(id, "1.1.0")]);
  forget("from");
  await share("carol", null as never);
  await started();
  expect((await installed())[id]).toMatchObject({ version: "1.1.0" });
  expect((await describe()).access ?? {}).toEqual({});
});

test("a fragment removed while its update waits stays out, and can come back", async () => {
  const { run, during, started, crash, installed, stored } = await setUp();
  const id = "org.example.b";
  await run(alice, "install", [await release(id, "0.9.0")]);
  await run(alice, "install", [await build("1")]);
  await during(alice, "follow", [await build("2")]);
  await during(alice, "remove", id);
  // a build that was under way arrives before the code without it starts
  await during(alice, "follow", [await build("3")]);
  await started();
  expect(await installed()).toEqual({});
  expect(stored()).toEqual([]);
  expect(await run(alice, "install", [await release(id, "2.0.0")])).not.toHaveProperty("error");

  // the host stops before either started
  await during(alice, "install", [await release(id, "2.1.0")]);
  await crash(alice, "remove", id);
  await run(alice, "list");
  expect(await installed()).toEqual({});
  expect(stored()).toEqual([]);
});

test("an application is installed with what it needs, and takes it away again", async () => {
  const { run, installed, describe } = await setUp();
  const suite = async (version: string, needs: string[]) => {
    const { archive, origin } = await release("org.example.suite", version);
    const { manifest, files } = archive as BuiltArchive;
    const requires = needs.map((fragment) => ({
      kind: "fragment",
      token: fragment,
      fragment,
      range: "*",
    }));
    return { archive: { manifest: { ...manifest, requires }, files }, origin } as ReleaseToInstall;
  };
  const [a, b] = ["org.example.a", "org.example.b"];
  const along = async (id: string) => ({ ...(await release(id, "1.0.0")), brought: true });
  const all = [await suite("1.0.0", [a, b]), await along(a), await along(b)];
  expect((await run(alice, "install", all)).error).toBeUndefined();
  expect((await describe()).layout).toEqual([{ command: "org.example.host/do", zone: "side" }]);
  expect((await run(alice, "setting")).value).toMatchObject({ value: "blue", from: "application" });
  expect((await installed())[a]?.installed?.brought).toBe(true);
  expect((await run(alice, "remove", b)).error).toMatch(/required by/);
  await run(alice, "install", [await release(b, "1.1.0")]);
  expect((await run(alice, "leaving", "org.example.suite")).value).toEqual([
    "org.example.suite",
    a,
    b,
  ]);
  expect((await run(alice, "remove", "org.example.suite")).error).toBeUndefined();
  expect(await installed()).toEqual({});
  expect((await describe()).layout).toEqual([]);

  // what the owner asked for, or another needs, stays
  await run(alice, "install", [await suite("1.0.0", [b]), await release(b, "1.0.0")]);
  await run(alice, "remove", "org.example.suite");
  expect(Object.keys(await installed())).toEqual([b]);
});

test("a host that loads no code says so", async () => {
  const { run } = await setUp({ supervised: false });
  expect((await run(alice, "installs")).value).toBe("none");
  expect((await run(alice, "install", [await release("org.example.b", "1.0.0")])).error).toMatch(
    /only the fragments it was built with/,
  );
});
