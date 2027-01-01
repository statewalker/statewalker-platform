// Many sessions of several members on one server (statewalker-platform#742): 100 sessions, 25 per
// user, each with its own token and WebSockets, all in flight at once.
//
//   user   role in alice/team   a runtime of their own
//   alice  owner                alice/notes  (the notes application)
//   bob    editor               bob/notes    (the notes application)
//   carol  viewer               carol/files  (the files application)
//   dave   not a member         dave/files   (the files application)
//
// Every text the scenario writes, and every file's name, holds a mark that names who may see it: `mk.ab.<rest>` is for
// alice and bob. Everything a session receives, HTTP replies and frames alike, is searched for
// marks, but for those its own request named: one that does not name the session's user is a leak, wherever it came from. Marks are
// unique, so a reply that reached the wrong session shows too.
//
// The steps: the runtimes and their access; the sessions connect; rounds in which every session
// works at once, in its own runtime and in the team's, and tries what its role forbids; nothing was
// lost; each member's jobs and views are theirs; access taken back from a user with open sessions;
// a restart, all sessions back at once.

import assert from "node:assert/strict";
import type { Port } from "@statewalker/core.host";
import { runtimePrefix } from "@statewalker/core.host";
import { Subscriber } from "@statewalker/core.host/testing";
import { devLogin, type HostRun } from "@statewalker/devkit.app.node/hosts";
import {
  AddNote,
  ListNotes,
  notesViewOf,
  RemoveNote,
  ShowNotes,
} from "@statewalker/fragment.notes/api";
import { ExportSlowly, ID as NOTES_EXPORT } from "@statewalker/fragment.notes-export/api";
import { Search, ShowSearch, searchView } from "@statewalker/fragment.search/api";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import { ListFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { jobsView, ListJobs, ShowJobs } from "@statewalker/system.jobs/api";
import { notesApp, notesFilesApp } from "../application.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON, checked by the asserts
type Json = any;

const TEAM = "alice/team";
const USERS = ["alice", "bob", "carol", "dave"] as const;
type User = (typeof USERS)[number];
/** Each user's own runtime and its application. */
const OWN: Record<User, { runtime: string; application: string }> = {
  alice: { runtime: "alice/notes", application: notesApp.id },
  bob: { runtime: "bob/notes", application: notesApp.id },
  carol: { runtime: "carol/files", application: notesFilesApp.id },
  dave: { runtime: "dave/files", application: notesFilesApp.id },
};
/** Who may see what is written where in the team's runtime. */
const EVERY_MEMBER = "abc";
const NOT_VIEWERS = "ab";
const OWNER = "a";

const ROOT = "resource://notes";
/** A word in every file, so that one search would find them all. */
const WORD = "harbour";

const letterOf = (user: string) => user[0] as string;
const mark = (audience: string, rest: string) => `mk.${audience}.${rest}`;
/** A file's name: a mark other than its text's, so that a name repeated never hides a text. */
const nameOf = (audience: string, rest: string) => `${mark(audience, rest)}.md`;
/** The marks in `text` that `user` may not see. */
export const leaksIn = (user: string, text: string): string[] =>
  [...text.matchAll(/mk\.([a-d]+)\.[\w-]+/g)]
    .filter(([, audience]) => !audience?.includes(letterOf(user)))
    .map(([found]) => found);

export interface SessionsOptions {
  /** How many sessions, shared evenly among the four users. */
  sessions?: number;
  /** How many rounds each session works. */
  rounds?: number;
  log?: (line: string) => void;
}

/** One session: a user signed in once more, with connections of its own. */
class Session {
  readonly name: string;
  readonly user: User;
  readonly own: string;
  readonly member: boolean;
  /** Its views of its own runtime and, for a member, of the team's. */
  views: { own?: Subscriber; team?: Subscriber } = {};
  token = "";
  /** What it received that it may not see, and from where. */
  readonly leaks: string[] = [];
  /** The marks it received, which show that the check has something to check. */
  marks = 0;
  frames = 0;
  readonly #run: HostRun;
  readonly #stats: Stats;

  constructor(n: number, run: HostRun, stats: Stats) {
    this.user = USERS[n % USERS.length] as User;
    this.name = `${this.user}-${Math.floor(n / USERS.length)}`;
    this.own = OWN[this.user].runtime;
    this.member = this.user !== "dave";
    this.#run = run;
    this.#stats = stats;
  }

  get edge() {
    if (!this.#run.edge) throw new Error(`${this.#run.host} has no edge to call`);
    return this.#run.edge;
  }

  /** Checks what it received; `asked`: its own request, whose marks a refusal may repeat. */
  #received(from: string, text: string, asked = "") {
    this.marks += text.match(/mk\./g)?.length ?? 0;
    const known = new Set(leaksIn(this.user, asked));
    for (const leak of leaksIn(this.user, text).filter((found) => !known.has(found)))
      this.leaks.push(`${this.name}, ${from}: ${leak}`);
  }

  /** Signs in: a token of this session's own. */
  async signIn() {
    this.token = await devLogin(this.edge.fetch)(this.user);
  }

  /** Opens its connections, all checked. */
  async connect() {
    const open = async (runtime: string, kind: "runtime" | "events") => {
      const port = await this.#run.connect(runtime, kind, this.token);
      port.addEventListener("message", (e: { data: unknown }) => {
        this.frames++;
        const text = typeof e.data === "string" ? e.data : JSON.stringify(e.data);
        this.#received(`${kind} connection to ${runtime}`, text);
      });
      return port;
    };
    // every user's sessions claim the same ids: the hub must keep the users apart by itself
    const view = async (runtime: string) =>
      new Subscriber(`tab-${this.name.split("-")[1]}`, await open(runtime, "runtime"));
    const start = (port: Port) => (port as { start?(): void }).start?.();
    const [own, team] = await Promise.all([
      view(this.own),
      this.member ? view(TEAM) : undefined,
      open(this.own, "events").then(start),
      this.member ? open(TEAM, "events").then(start) : undefined,
    ]);
    this.views = { own, ...(team ? { team } : {}) };
  }

  /** One request to `runtime`: its status and value, the reply's whole text checked. */
  async request(runtime: string, path: string, init: RequestInit = {}) {
    const done = this.#stats.begin(this);
    try {
      const res = await this.edge.fetch(
        new Request(`http://local${runtimePrefix(runtime)}/${path}`, {
          ...init,
          headers: { authorization: `Bearer ${this.token}` },
        }),
      );
      const text = await res.text();
      this.#received(
        `${path} of ${runtime}`,
        text,
        `${decodeURIComponent(path)} ${init.body ?? ""}`,
      );
      return { status: res.status, text };
    } finally {
      done();
    }
  }

  async call(runtime: string, method: string, ...args: unknown[]) {
    const { status, text } = await this.request(runtime, `api/${method}`, {
      method: "POST",
      body: JSON.stringify({ args }),
    });
    return { status, ...(JSON.parse(text) as { value?: Json; error?: Json }) };
  }

  /** A command that must succeed: its value. */
  async run(runtime: string, command: { id: string }, args: object = {}): Promise<Json> {
    const reply = await this.call(runtime, "run", command.id, args);
    assert.equal(
      reply.status,
      200,
      `${this.name}: ${command.id} on ${runtime}: ${JSON.stringify(reply.error)}`,
    );
    return reply.value;
  }

  /** A command that must be refused with `status`. */
  async refused(status: number, runtime: string, command: { id: string }, args: object = {}) {
    const reply = await this.call(runtime, "run", command.id, args);
    assert.equal(
      reply.status,
      status,
      `${this.name}: ${command.id} on ${runtime} ${JSON.stringify(args)}`,
    );
  }
}

/** How many sessions had a request in flight at once, and how long requests took. */
class Stats {
  readonly #inFlight = new Map<Session, number>();
  most = 0;
  times: number[] = [];

  begin(session: Session) {
    const at = performance.now();
    this.#inFlight.set(session, (this.#inFlight.get(session) ?? 0) + 1);
    this.most = Math.max(this.most, this.#inFlight.size);
    return () => {
      this.times.push(performance.now() - at);
      const left = (this.#inFlight.get(session) ?? 1) - 1;
      if (left) this.#inFlight.set(session, left);
      else this.#inFlight.delete(session);
    };
  }

  /** "n requests, half within … ms, 95% within … ms" since the last summary. */
  summary() {
    const times = this.times.splice(0).sort((a, b) => a - b);
    const at = (q: number) => Math.round(times[Math.floor((times.length - 1) * q)] ?? 0);
    return `${times.length} requests, half within ${at(0.5)} ms, 95% within ${at(0.95)} ms, the slowest ${at(1)} ms`;
  }
}

/** Waits until `check` holds. */
async function until(what: string, check: () => unknown | Promise<unknown>, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out: ${what}`);
}

export async function sessionsScenario(
  run: HostRun,
  { sessions: count = 100, rounds = 3, log = console.log }: SessionsOptions = {},
) {
  assert.ok(count >= 8 && count % 4 === 0, "sessions: a multiple of 4, 8 or more");
  // the check itself finds what it must, and only that
  assert.deepEqual(leaksIn("bob", `{"a":"${mark("a", "x")} ${mark("ab", "y")}"}`), ["mk.a.x"]);

  const stats = new Stats();
  const sessions = Array.from({ length: count }, (_, n) => new Session(n, run, stats));
  const of = (user: User) => sessions.filter((s) => s.user === user);
  const [alice, bob, carol] = USERS.map((u) => of(u)[0]) as [Session, Session, Session, Session];
  const members = sessions.filter((s) => s.member);
  const perUser = count / USERS.length;
  /** `work` in every session at once. */
  const all = (work: (s: Session) => Promise<unknown>, among = sessions) =>
    Promise.all(among.map(work));
  /** The team's runtime opens no connection for `s`. */
  const shutOut = async (s: Session) => {
    const entered = await run.connect(TEAM, "runtime", s.token).then(
      () => true,
      () => false,
    );
    assert.equal(entered, false, `${s.name} got into ${TEAM}`);
  };
  const noLeaks = (when: string) => {
    const leaks = sessions.flatMap((s) => s.leaks);
    assert.equal(
      leaks.length,
      0,
      `${when}: ${leaks.length} leaks:\n${leaks.slice(0, 20).join("\n")}`,
    );
  };

  log(
    `\n1. ${count} sessions of ${USERS.length} users sign in, on five app runtimes of two applications`,
  );
  await all((s) => s.signIn());
  assert.equal(new Set(sessions.map((s) => s.token)).size, count, "a token per session");
  const create = async (s: Session, id: string, application: string, overlay = {}) => {
    const options = { id, owner: s.user, application, overlay };
    const made = await s.call(id, "create", options);
    assert.equal(made.status, 200, JSON.stringify(made.error));
  };
  for (const user of USERS)
    await create(of(user)[0] as Session, OWN[user].runtime, OWN[user].application);
  await create(alice, TEAM, notesApp.id, { add: [NOTES_EXPORT] });
  assert.equal((await alice.call(TEAM, "share", "bob", "editor")).status, 200);
  assert.equal((await alice.call(TEAM, "share", "carol", "viewer")).status, 200);
  const rules = [
    { path: `${ROOT}/owner`, mode: "hidden", role: "editor" },
    { path: `${ROOT}/owner`, mode: "hidden", role: "viewer" },
    { path: `${ROOT}/editors`, mode: "hidden", role: "viewer" },
  ];
  assert.equal((await alice.call(TEAM, "setRules", rules)).status, 200);

  log("2. Every session connects; the team's runtime lets no other user in");
  await all((s) => s.connect());
  await all(shutOut, of("dave"));
  // views every member shares, and views of each member's own
  await alice.run(TEAM, ShowExplorer);
  await all((s) => s.run(TEAM, ShowNotes), members);
  await all((s) => s.run(TEAM, ShowSearch), members);
  await all((s) => s.run(TEAM, ShowJobs), members);
  await all(
    (s) =>
      (s.views.team as Subscriber).until(
        () =>
          s.views.team?.model(searchView(s.user)) &&
          s.views.team?.model(jobsView(s.user)) &&
          s.views.team?.model(notesViewOf(s.user)),
        60_000,
      ),
    members,
  );
  /** No session of a member has a view of another member's own. */
  const ownViewsOnly = () => {
    for (const s of members)
      for (const other of USERS.filter((u) => u !== s.user))
        for (const view of [jobsView(other), searchView(other), notesViewOf(other)])
          assert.ok(!s.views.team?.surfaces().includes(view), `${s.name} has ${other}'s ${view}`);
  };
  ownViewsOnly();
  log(`   ${stats.summary()}`);

  log(`3. ${rounds} rounds, every session at work at once`);
  /** What was written, to find all of it afterwards. */
  const notes: string[] = [];
  const files = { shared: [] as string[], owner: [] as string[], editors: [] as string[] };

  /** What a session does in a runtime of its own, which nobody else may see. */
  const inOwn = async (s: Session, round: number) => {
    const mine = mark(letterOf(s.user), `text-${s.name}-${round}`);
    const uri = `${ROOT}/${nameOf(letterOf(s.user), `${s.name}-${round}`)}`;
    await s.run(s.own, WriteFile, { uri, text: `# ${WORD}\n\n${mine}\n` });
    assert.equal((await s.run(s.own, ReadFile, { uri })).text, `# ${WORD}\n\n${mine}\n`);
    if (OWN[s.user].application === notesApp.id) {
      assert.equal((await s.run(s.own, AddNote, { text: mine })).text, mine);
    }
  };
  /** What another user's runtime answers to it: nothing. */
  const inAnothers = async (s: Session, round: number) => {
    const other = USERS[(USERS.indexOf(s.user) + 1 + (round % 3)) % 4] as User;
    const { runtime } = OWN[other];
    const uri = `${ROOT}/${nameOf(letterOf(other), `${other}-0-0`)}`;
    await s.refused(403, runtime, ReadFile, { uri });
    await s.refused(403, runtime, WriteFile, { uri, text: "taken over" });
    const content = await s.request(runtime, `content?uri=${encodeURIComponent(uri)}`);
    assert.equal(content.status, 403, `${s.name}: the content of ${uri}`);
  };
  /** What it does in the team's runtime, by its role. */
  const inTeam = async (s: Session, round: number) => {
    const id = `${s.name}-${round}`;
    const write = async (folder: keyof typeof files, audience: string) => {
      const uri = `${ROOT}/${folder}/${nameOf(audience, id)}`;
      const text = `# ${WORD}\n\n${mark(audience, `text-${id}`)}\n`;
      await s.run(TEAM, WriteFile, { uri, text });
      files[folder].push(nameOf(audience, id));
      assert.equal((await s.run(TEAM, ReadFile, { uri })).text, text);
    };
    const note = async () => {
      const text = mark(EVERY_MEMBER, `note-${id}`);
      assert.equal((await s.run(TEAM, AddNote, { text })).text, text);
      notes.push(text);
    };
    const taken = { uri: `${ROOT}/shared/${nameOf(EVERY_MEMBER, id)}`, text: "not mine to write" };
    switch (s.user) {
      case "alice":
        await Promise.all([write("shared", EVERY_MEMBER), write("owner", OWNER), note()]);
        break;
      case "bob":
        await Promise.all([write("shared", EVERY_MEMBER), write("editors", NOT_VIEWERS), note()]);
        await s.refused(404, TEAM, ReadFile, {
          uri: `${ROOT}/owner/${nameOf(OWNER, "alice-0-0")}`,
        });
        assert.equal((await s.call(TEAM, "share", "dave", "viewer")).status, 403);
        break;
      case "carol":
        await s.refused(403, TEAM, WriteFile, taken);
        await s.refused(403, TEAM, AddNote, { text: "not mine to add" });
        await s.refused(404, TEAM, ReadFile, {
          uri: `${ROOT}/editors/${nameOf(NOT_VIEWERS, "bob-0-0")}`,
        });
        break;
      case "dave":
        await s.refused(403, TEAM, WriteFile, taken);
        await s.refused(403, TEAM, ListNotes);
        await s.refused(403, TEAM, Search, { query: WORD });
        return;
    }
    // what a member finds and lists, checked as everything received is
    await s.run(TEAM, ListNotes);
    await s.run(TEAM, Search, { query: WORD, limit: 50, text: true });
    // typed into the view of one's own, which no other member sees
    const typed = mark(letterOf(s.user), `typed-${id}`);
    for (const query of [typed, WORD]) await searchInView(s, query);
  };
  for (let round = 0; round < rounds; round++) {
    const from = performance.now();
    await all((s) => Promise.all([inOwn(s, round), inAnothers(s, round), inTeam(s, round)]));
    log(`   round ${round + 1}: ${Math.round(performance.now() - from)} ms, ${stats.summary()}`);
    noLeaks(`round ${round + 1}`);
  }
  assert.equal(stats.most, count, "every session had a request in flight at once");
  log(`   ${stats.most} sessions had requests in flight at once`);

  log("4. Nothing was lost, and every member sees all that is theirs to see");
  /** What each user lists in the team's runtime and in their own. */
  const complete = async () => {
    await all(
      async (s) => {
        const listed = (await s.run(TEAM, ListNotes)).notes.map((n: Json) => n.text);
        assert.deepEqual([...listed].sort(), [...notes].sort(), `${s.name}: the team's notes`);
        const names = async (runtime: string, uri: string) =>
          (await s.run(runtime, ListFiles, { uri })).entries.map((e: Json) => e.name).sort();
        assert.deepEqual(await names(TEAM, `${ROOT}/shared`), [...files.shared].sort());
        const folders = await names(TEAM, ROOT);
        assert.equal(folders.includes("owner"), s.user === "alice", `${s.name}: ${folders}`);
        assert.equal(folders.includes("editors"), s.user !== "carol", `${s.name}: ${folders}`);
      },
      [alice, bob, carol],
    );
    for (const user of USERS) {
      const s = of(user)[0] as Session;
      const entries = (await s.run(s.own, ListFiles, { uri: ROOT })).entries;
      const mine = entries.filter((e: Json) => e.name.startsWith(mark(letterOf(user), `${user}-`)));
      assert.equal(mine.length, perUser * rounds, `${user}'s files`);
    }
  };
  await complete();
  // the shared view shows every note in every member's session, by the frames alone
  await all((s) => (s.views.team as Subscriber).until(() => sees(s, notes), 60_000), members);
  // the owner's search finds what is hidden from the others, so the others' had it to leave out
  await until("the owner's private files are indexed", async () => {
    const query = mark(OWNER, "text-alice-0-0");
    const { results } = await alice.run(TEAM, Search, { query, under: `${ROOT}/owner`, limit: 50 });
    return JSON.stringify(results).includes("alice-0-0");
  });
  for (const s of [bob, carol]) {
    const found = await s.run(TEAM, Search, { query: "alice-0-0", limit: 50, text: true });
    assert.ok(!JSON.stringify(found).includes("/owner/"), `${s.name} found an owner's file`);
    // in the view too, whose results come in frames
    await searchInView(s, "alice-0-0");
  }
  noLeaks("after the rounds");

  log("5. Jobs of several members at once: each sees their own, the owner all");
  const [jobsOfAlice, jobsOfBob] = await Promise.all(
    [of("alice"), of("bob")].map((mine) =>
      all((s) => s.run(TEAM, ExportSlowly, { batch: 100 }), mine.slice(0, 5)),
    ),
  );
  const started = [...(jobsOfAlice ?? []), ...(jobsOfBob ?? [])].map(
    (j) => (j as { job: string }).job,
  );
  assert.equal(new Set(started).size, 2 * Math.min(5, perUser), "a job per start");
  await until("the jobs end", async () => {
    // beside them, the runtime's own (the build fragment reads the files): the owner sees those too
    const { jobs } = (await alice.run(TEAM, ListJobs)) as { jobs: Json[] };
    const ours = jobs.filter((j) => started.includes(j.id));
    assert.equal(ours.length, started.length, "the owner sees every member's jobs");
    return ours.every((j) => j.status === "complete");
  });
  await all(async (s) => {
    const starters = (await s.run(TEAM, ListJobs)).jobs.map((j: Json) => j.starter);
    if (s.user === "bob") assert.deepEqual(new Set(starters), new Set(["bob"]), s.name);
    if (s.user === "carol") assert.deepEqual(starters, [], s.name);
  }, members);
  ownViewsOnly();
  noLeaks("the jobs");

  log("6. Access taken back from a user whose sessions are open");
  assert.equal((await alice.call(TEAM, "share", "bob", null)).status, 200);
  const later = mark("ac", "after-bob");
  notes.push(later);
  await alice.run(TEAM, AddNote, { text: later });
  await all(
    (s) => (s.views.team as Subscriber).until(() => sees(s, [later]), 60_000),
    members.filter((s) => s.user !== "bob"),
  );
  await all((s) => s.refused(403, TEAM, ListNotes), of("bob"));
  await all(shutOut, of("bob"));
  noLeaks("access taken back");
  await alice.run(TEAM, RemoveNote, {
    confirm: false,
    id: (await alice.run(TEAM, ListNotes)).notes.find((n: Json) => n.text === later).id,
  });
  notes.pop();
  assert.equal((await alice.call(TEAM, "share", "bob", "editor")).status, 200);

  log("7. The host restarts; every session is back at once, with what was there");
  await run.restart();
  const from = performance.now();
  await all((s) => s.connect());
  await all(
    (s) =>
      (s.views.team as Subscriber).until(
        () => sees(s, notes) && s.views.team?.model(searchView(s.user)),
        60_000,
      ),
    members,
  );
  ownViewsOnly();
  await complete();
  await all((s) => inAnothers(s, 0));
  await all((s) => s.refused(403, TEAM, ListNotes), of("dave"));
  log(`   back in ${Math.round(performance.now() - from)} ms, ${stats.summary()}`);
  noLeaks("the restart");

  const sum = (of: (s: Session) => number) => sessions.reduce((n, s) => n + of(s), 0);
  for (const s of sessions) assert.ok(s.marks > 0, `${s.name} received nothing to check`);
  log(
    `\n${sum((s) => s.marks)} marks checked in the replies and ${sum((s) => s.frames)} frames: no leak`,
  );
}

/** Searches for `query` in the search view of the session's user. */
async function searchInView(s: Session, query: string) {
  const outcome = await s.views.team?.act(searchView(s.user), "search", { query });
  assert.deepEqual(outcome, { ok: true }, `${s.name}: a search in its view`);
}

/** Whether the team's notes view in `s` shows each of `texts`. */
function sees(s: Session, texts: string[]): boolean {
  const shown = JSON.stringify(s.views.team?.model(notesViewOf(s.user)) ?? {});
  return texts.every((text) => shown.includes(`${text}"`));
}
