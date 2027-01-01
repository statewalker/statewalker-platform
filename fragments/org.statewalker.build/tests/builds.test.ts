// Builds on the test application (statewalker/statewalker-root#859): a project whose manifest
// names a builder is built into its output folder; editing a file builds again what it touches
// and nothing else; problems come and go with the sources; the state is the builder instance's,
// so a build resumes after the runtime sleeps; what each caller reads is what they see.

import { redact } from "@statewalker/core.sdk/access";
import { ReadFile, StatFile } from "@statewalker/system.files/api";
import { writeText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeEach, expect, test } from "vitest";
import {
  Build,
  type BuildInfo,
  BuildStatus,
  CleanBuild,
  ListProblems,
  MAX_PROJECT,
  type ProjectProblem,
} from "../src/api.js";
import { ignoreOf } from "../src/builder.js";
import { start, until } from "./app.js";
import { nextRead, opened, runs, UPPER } from "./stand-in.js";

const SITE = "resource://w/site";

beforeEach(() => runs.clear());

async function project(
  manifest: object = { name: "site", builders: [UPPER] },
  mounts: string[] = ["w"],
) {
  const app = await start(mounts);
  const { alice, write } = app;
  await write(alice, `${SITE}/.project/manifest.json`, JSON.stringify(manifest));
  await write(alice, `${SITE}/a.txt`, "one\n");
  await write(alice, `${SITE}/b.txt`, "two\n");
  await write(alice, "resource://w/outside.txt", "not the site's\n");
  return app;
}

type App = Awaited<ReturnType<typeof project>>;

const text = async (app: App, uri: string) =>
  (await app.ok<{ text: string }>(app.alice, ReadFile, { uri })).text;
const exists = async (app: App, uri: string) =>
  (await app.ok<{ exists: boolean }>(app.alice, StatFile, { uri })).exists;
const status = async (app: App, token = app.alice) =>
  (await app.ok<{ builds: BuildInfo[] }>(token, BuildStatus, { project: "site" })).builds;

test("a project whose manifest names a builder is built into its output folder", async () => {
  const app = await project();
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(builds).toEqual([
    expect.objectContaining({
      project: SITE,
      name: "site",
      builder: UPPER,
      title: "Upper case",
      state: "ok",
      problems: 0,
      output: `${SITE}/build`,
    }),
  ]);
  expect(await text(app, `${SITE}/build/a.txt`)).toBe("ONE\n");
  expect(await text(app, `${SITE}/build/b.txt`)).toBe("TWO\n");
  // only the project's files: nothing outside it, nor its configuration
  expect(await exists(app, `${SITE}/build/outside.txt`)).toBe(false);
  expect(await exists(app, `${SITE}/build/.project`)).toBe(false);
  // the project is named by its URI too
  const again = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: SITE });
  expect(again.builds[0]?.state).toBe("ok");
});

test("what is no source: settings, packages, the output, collections, and what the project ignores", async () => {
  const files = new MemFilesApi();
  await writeText(files, "/.projectignore", "drafts/\n");
  const ignored = await ignoreOf(files, "/build");
  for (const path of [
    ".project/manifest.json",
    "node_modules/a/index.js",
    "build/a.txt",
    "collections/papers.collection.json",
    "drafts/a.txt",
  ])
    expect(ignored(path), path).toBe(true);
  for (const path of ["a.txt", "collections/a.json", "docs/a b.md"])
    expect(ignored(path), path).toBe(false);
});

test("editing a file builds it again, and nothing else; its output follows", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  expect(Object.fromEntries(runs)).toEqual({ "a.txt": 1, "b.txt": 1 });
  const before = (await status(app))[0]?.at ?? 0;

  // the change stream builds it: no command asks
  await app.write(app.alice, `${SITE}/a.txt`, "one, edited\n");
  await until(async () => (await text(app, `${SITE}/build/a.txt`)) === "ONE, EDITED\n");
  await until(async () => ((await status(app))[0]?.at ?? 0) > before);
  expect(Object.fromEntries(runs)).toEqual({ "a.txt": 2, "b.txt": 1 });

  // a new file is built, a removed one's output goes
  await app.write(app.alice, `${SITE}/c.txt`, "three\n");
  await until(async () => (await exists(app, `${SITE}/build/c.txt`)) === true);
  await app.ok(app.alice, { id: "system.files/delete" }, { uri: `${SITE}/b.txt`, confirm: false });
  await until(async () => (await exists(app, `${SITE}/build/b.txt`)) === false);
  expect(runs.get("b.txt")).toBe(1);
  // writing the output builds nothing
  expect(Object.fromEntries(runs)).toEqual({ "a.txt": 2, "b.txt": 1, "c.txt": 1 });
});

test("a project built before is followed after a sleep, though nobody looks at its builds", async () => {
  const app = await project();
  // never asked for: left alone
  await new Promise((r) => setTimeout(r, 300));
  expect(await exists(app, `${SITE}/build/a.txt`)).toBe(false);
  await app.ok(app.alice, Build, { project: "site" });
  await app.h.sleep();
  await app.write(app.alice, `${SITE}/a.txt`, "after a sleep\n");
  await until(async () => (await text(app, `${SITE}/build/a.txt`)) === "AFTER A SLEEP\n");
});

test("problems come with a source and go when it is fixed", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  await app.write(app.alice, `${SITE}/a.txt`, "fine\nan ERROR here\n");
  await until(async () => (await status(app))[0]?.state === "failed");
  const [info] = await status(app);
  expect(info).toEqual(expect.objectContaining({ problems: 1, errors: 1 }));
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems).toEqual([
    {
      project: SITE,
      uri: `${SITE}/a.txt`,
      builder: UPPER,
      path: "a.txt",
      line: 2,
      column: 4,
      severity: "error",
      message: "an ERROR",
    },
  ]);
  await app.write(app.alice, `${SITE}/a.txt`, "fixed\n");
  await until(async () => (await status(app))[0]?.state === "ok");
  expect(
    (await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {})).problems,
  ).toEqual([]);
  expect(await text(app, `${SITE}/build/a.txt`)).toBe("FIXED\n");
});

test("the manifest's output folder; a nature turns a builder on; clean forgets", async () => {
  const app = await project({ name: "site", natures: [UPPER], output: "out/www" });
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(builds[0]?.output).toBe(`${SITE}/out/www`);
  expect(await text(app, `${SITE}/out/www/a.txt`)).toBe("ONE\n");
  const { cleaned } = await app.ok<{ cleaned: string[] }>(app.alice, CleanBuild, {
    project: "site",
  });
  expect(cleaned).toEqual([`${SITE}/out/www`]);
  expect(await exists(app, `${SITE}/out/www`)).toBe(false);
  expect((await status(app))[0]?.state).toBe("idle");
  // the next build is full again
  await app.ok(app.alice, Build, { project: "site" });
  expect(Object.fromEntries(runs)).toEqual({ "a.txt": 2, "b.txt": 2 });
});

test("the state is the builder instance's: after the runtime sleeps, the build resumes", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  await app.write(app.alice, `${SITE}/a.txt`, "an ERROR\n");
  await until(async () => (await status(app))[0]?.state === "failed");
  await app.h.sleep();
  // the problems are read back from the instance, with no build
  expect((await status(app))[0]).toEqual(expect.objectContaining({ problems: 1, errors: 1 }));
  // a build after the wake runs only what changed meanwhile: nothing
  await app.ok(app.alice, Build, { project: "site" });
  expect(Object.fromEntries(runs)).toEqual({ "a.txt": 2, "b.txt": 1 });
  // and `full` runs everything again
  await app.ok(app.alice, Build, { project: "site", full: true });
  expect(Object.fromEntries(runs)).toEqual({ "a.txt": 3, "b.txt": 2 });
});

test("a build and a reading that both open the state after a wake: the output is still followed", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  await text(app, `${SITE}/build/a.txt`);
  await app.h.sleep();
  // a page comes back: its views read the builds while a build of its own starts and ends first
  nextRead.waits = 300;
  opened.times = 0;
  const reading = status(app);
  await until(async () => nextRead.waits === 0);
  await Promise.all([reading, app.ok(app.alice, Build, { project: "site" })]);
  // one engine: a second would tell of its outputs in a list nobody reads
  expect(opened.times).toBe(1);
  for (const n of [1, 2, 3]) {
    await app.write(app.alice, `${SITE}/a.txt`, `edit ${n}\n`);
    // read again only once the change stream says that it was written
    await until(async () => (await text(app, `${SITE}/build/a.txt`)) === `EDIT ${n}\n`, 3000);
  }
});

test("each caller reads what they see; building needs write access", async () => {
  const app = await project();
  await app.write(app.alice, `${SITE}/secret/s.txt`, "an ERROR\n");
  await app.write(app.alice, `${SITE}/a.txt`, "an ERROR\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/secret`, mode: "hidden", user: "bob" },
  ]);
  const built = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(built.builds[0]?.errors).toBe(1);
  const of = async (token: string) =>
    (
      await app.ok<{ problems: ProjectProblem[] }>(token, ListProblems, { project: "site" })
    ).problems
      .map((p) => p.path)
      .sort();
  // secret/ is hidden from bob, the output folder is not: secret/ is left out (a warning at it)
  expect(await of(app.alice)).toEqual(["a.txt", "secret"]);
  expect(await of(app.bob)).toEqual(["a.txt"]);
  expect(await of(app.carol)).toEqual(["a.txt", "secret"]);
  // a viewer reads the status, and may not build
  expect((await status(app, app.carol))[0]?.state).toBe("failed");
  expect((await app.run(app.carol, Build, { project: "site" })).status).toBe(403);
  // a project the caller does not see is no project for them: the declared `not-found`, as for
  // one that does not exist (statewalker/statewalker-root#1011)
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: SITE, mode: "hidden", user: "bob" },
  ]);
  const hidden = await app.run(app.bob, Build, { project: "site" });
  const missing = await app.run(app.bob, Build, { project: "nowhere" });
  expect(hidden).toMatchObject({ status: 422, error: 'No project "site"' });
  expect(missing).toMatchObject({ status: 422, error: 'No project "nowhere"' });
  expect((await app.run(app.bob, ListProblems, { project: "site" })).status).toBe(422);
  // the limits are the schema's: the runtime refuses what does not fit before the command runs
  const long = await app.run(app.alice, Build, { project: "x".repeat(MAX_PROJECT + 1) });
  expect(long.status).toBe(400);
  expect((await app.run(app.alice, Build, { project: "site", extra: 1 })).status).toBe(400);
  expect((await app.ok<{ builds: BuildInfo[] }>(app.bob, BuildStatus, {})).builds).toEqual([]);
});

test("an output folder outside the project is refused: nothing written, the manifest's problem", async () => {
  const app = await project(undefined, ["w", "other"]);
  await app.write(app.alice, "resource://other/keep.txt", "other mount\n");
  for (const output of [
    "../out",
    "/abs",
    "resource://other/x",
    ".project/out",
    ".git/x",
    "a/../../out",
  ]) {
    await app.write(
      app.alice,
      `${SITE}/.project/manifest.json`,
      JSON.stringify({ name: "site", builders: [UPPER], output }),
    );
    const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
    expect(builds[0]?.state, output).toBe("failed");
    expect(builds[0]?.error, output).toMatch(
      /output folder .* must be a folder inside the project/,
    );
    const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {
      project: "site",
    });
    expect(problems, output).toEqual([
      expect.objectContaining({
        path: ".project/manifest.json",
        uri: `${SITE}/.project/manifest.json`,
        severity: "error",
      }),
    ]);
  }
  // nothing landed anywhere but where it may
  for (const uri of [
    "resource://w/out",
    "resource://w/abs",
    `${SITE}/.project/out`,
    `${SITE}/.git`,
    "resource://other/x",
    `${SITE}/build`,
  ])
    expect(await exists(app, uri), uri).toBe(false);
  // a fixed manifest builds again
  await app.write(
    app.alice,
    `${SITE}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER], output: "dist" }),
  );
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(builds[0]?.state).toBe("ok");
  expect(await text(app, `${SITE}/dist/a.txt`)).toBe("ONE\n");
});

test("the build's own output writes do not build again: no echo loop", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  const at = (await status(app))[0]?.at;
  // the change stream heard the output (a preview reloads on it), and builds nothing for it
  await new Promise((r) => setTimeout(r, 500));
  expect((await status(app))[0]?.at).toBe(at);
  expect(Object.fromEntries(runs)).toEqual({ "a.txt": 1, "b.txt": 1 });
  // one edit: one build, then quiet again
  await app.write(app.alice, `${SITE}/a.txt`, "edited\n");
  await until(async () => ((await status(app))[0]?.at ?? 0) > (at ?? 0));
  const after = (await status(app))[0]?.at;
  await new Promise((r) => setTimeout(r, 500));
  expect((await status(app))[0]?.at).toBe(after);
  expect(Object.fromEntries(runs)).toEqual({ "a.txt": 2, "b.txt": 1 });
});

test("problems carry the URI they are about: the runtime's reply redaction drops a hidden one", async () => {
  const app = await project();
  await app.write(app.alice, `${SITE}/secret/s.txt`, "an ERROR quoting the secret\n");
  await app.ok(app.alice, Build, { project: "site" });
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems.map((p) => p.uri)).toEqual([`${SITE}/secret/s.txt`]);
  // the safety net over every reply and view frame, whatever the fragment filtered
  const redacted = redact(problems, (uri) => !uri.startsWith(`${SITE}/secret`));
  expect(redacted).toEqual([]);
});

test("a source hidden from someone the output folder is not: left out, never copied", async () => {
  const app = await project();
  await app.write(app.alice, `${SITE}/private/salary.txt`, "bob earns less\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/private`, mode: "hidden", user: "bob" },
  ]);
  // bob, an editor, builds: nothing of private/ reaches the output he reads
  await app.ok(app.bob, Build, { project: "site" });
  expect(await exists(app, `${SITE}/build/private/salary.txt`)).toBe(false);
  expect(runs.get("private/salary.txt")).toBeUndefined();
  // alice is told why, as a warning; bob does not see it (it names a path hidden from him)
  const of = async (token: string) =>
    (await app.ok<{ problems: ProjectProblem[] }>(token, ListProblems, { project: "site" }))
      .problems;
  expect(await of(app.alice)).toEqual([
    expect.objectContaining({
      path: "private",
      severity: "warning",
      message: expect.stringMatching(/narrower/),
    }),
  ]);
  expect(await of(app.bob)).toEqual([]);
  expect((await status(app))[0]?.state).toBe("ok");
  // an agent's rule narrows the same way
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/private`, mode: "hidden", agent: true },
  ]);
  await app.ok(app.alice, Build, { project: "site" });
  expect(await exists(app, `${SITE}/build/private/salary.txt`)).toBe(false);
  // once the rule goes, the next build takes it
  await app.h.api("runtime", "alice/build", "setRules", []);
  await app.ok(app.alice, Build, { project: "site" });
  expect(await text(app, `${SITE}/build/private/salary.txt`)).toBe("BOB EARNS LESS\n");
  // and a rule set after it was built takes its output away on the next build
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/private`, mode: "hidden", user: "bob" },
  ]);
  await app.ok(app.alice, Build, { project: "site" });
  expect(await exists(app, `${SITE}/build/private/salary.txt`)).toBe(false);
});

test("an output folder holding files no build wrote is refused; Clean removes only a build's folder", async () => {
  const app = await project();
  await app.write(app.alice, `${SITE}/docs/contract.md`, "signed\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/docs`, mode: "read", user: "bob" },
  ]);
  // bob may edit the manifest, and points the output at a folder he may only read
  await app.write(
    app.bob,
    `${SITE}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER], output: "docs" }),
  );
  expect((await app.run(app.bob, Build, { project: "site" })).status).toBe(403);
  expect((await app.run(app.bob, CleanBuild, { project: "site" })).status).toBe(403);
  // the owner's build (or the change stream's) refuses a folder that holds files no build wrote
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(builds[0]?.state).toBe("failed");
  expect(builds[0]?.error).toMatch(/holds files no build wrote/);
  // and the owner's Clean removes nothing that is not a build's
  expect(
    (await app.ok<{ cleaned: string[] }>(app.alice, CleanBuild, { project: "site" })).cleaned,
  ).toEqual([]);
  expect(await text(app, `${SITE}/docs/contract.md`)).toBe("signed\n");
  expect(await exists(app, `${SITE}/docs/a.txt`)).toBe(false);
});

test("no file in the folder can claim it: a folder with others' files is refused, whatever it holds", async () => {
  const app = await project();
  await app.write(app.alice, `${SITE}/docs/secret.txt`, "the original\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/docs/secret.txt`, mode: "hidden", user: "bob" },
  ]);
  // bob may write docs/: he plants what an old mark looked like, and a source of the same name
  await app.write(app.bob, `${SITE}/docs/.statewalker-build`, "mine\n");
  await app.write(app.bob, `${SITE}/secret.txt`, "gone\n");
  await app.write(
    app.bob,
    `${SITE}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER], output: "docs" }),
  );
  // his own build is refused (he may not write all of docs/), and the owner's (or the stream's)
  // refuses a folder holding files no build wrote
  expect((await app.run(app.bob, Build, { project: "site" })).status).toBe(403);
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, { project: "site" });
  expect(builds[0]?.error).toMatch(/holds files no build wrote/);
  expect(await text(app, `${SITE}/docs/secret.txt`)).toBe("the original\n");
});

test("in the build's own folder, a build never overwrites or removes a file it did not write", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  // a build that ended after `at`, and nothing running: the builds started so far are done
  const doneAfter = async (at: number) => {
    const s = (await status(app))[0];
    return s?.state === "ok" && (s.at ?? 0) > at ? s : undefined;
  };
  const at = async () => (await status(app))[0]?.at ?? 0;
  // alice puts a file of her own in the output folder, hidden from bob
  await app.write(app.alice, `${SITE}/build/q3.txt`, "alice's\n");
  const beforeRule = await at();
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/build/q3.txt`, mode: "hidden", user: "bob" },
  ]);
  // the rule change builds the project again (#367): let that build end first, so that only the
  // build of bob's write is left to wait for
  await until(() => doneAfter(beforeRule));
  const beforeBob = await at();
  // bob writes a source of that name: its output would overwrite hers; it is left unbuilt. The
  // build does not fail and nothing is said at his source: he cannot tell her file is there
  // (#373); alice, who reads it, is told at her file
  await app.write(app.bob, `${SITE}/q3.txt`, "bob's\n");
  const problemsOf = async (token: string) =>
    (await app.ok<{ problems: ProjectProblem[] }>(token, ListProblems, { project: "site" }))
      .problems;
  // the build of bob's write ended, with alice's warning
  await until(async () => (await doneAfter(beforeBob)) && (await problemsOf(app.alice)).length > 0);
  expect((await status(app, app.bob))[0]).toMatchObject({ state: "ok", problems: 0, errors: 0 });
  expect((await status(app))[0]).toMatchObject({ problems: 1, errors: 0 });
  expect(await text(app, `${SITE}/build/q3.txt`)).toBe("alice's\n");
  expect(await problemsOf(app.alice)).toEqual([
    expect.objectContaining({
      path: "build/q3.txt",
      severity: "warning",
      message: expect.stringMatching(/no build wrote/),
    }),
  ]);
  expect(await problemsOf(app.bob)).toEqual([]);
  // removing his source removes nothing of hers
  await app.ok(app.bob, { id: "system.files/delete" }, { uri: `${SITE}/q3.txt`, confirm: false });
  await until(async () => (await status(app))[0]?.state === "ok");
  expect(await text(app, `${SITE}/build/q3.txt`)).toBe("alice's\n");
  // bob's Clean is refused without naming her file; alice's removes only what builds wrote
  const refused = await app.run(app.bob, CleanBuild, { project: "site" });
  expect(refused.status).toBe(403);
  expect(refused.error).not.toContain("q3");
  await app.ok(app.alice, CleanBuild, { project: "site" });
  expect(await exists(app, `${SITE}/build/a.txt`)).toBe(false);
  expect(await text(app, `${SITE}/build/q3.txt`)).toBe("alice's\n");
});

test("what a build wrote belongs to its output folder: moving the output away and back claims nothing", async () => {
  const app = await project();
  const manifest = (output: string) =>
    app.write(
      app.bob,
      `${SITE}/.project/manifest.json`,
      JSON.stringify({ name: "site", builders: [UPPER], output }),
    );
  // bob builds into an empty docs/, then back into build/, with a source q3.txt
  await manifest("docs");
  await app.ok(app.bob, Build, { project: "site" });
  await manifest("build");
  await app.write(app.bob, `${SITE}/q3.txt`, "bob's\n");
  await app.ok(app.bob, Build, { project: "site" });
  expect(await text(app, `${SITE}/build/q3.txt`)).toBe("BOB'S\n");
  // alice puts a file of hers in docs/, hidden from bob
  await app.write(app.alice, `${SITE}/docs/q3.txt`, "alice's private\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/docs/q3.txt`, mode: "hidden", user: "bob" },
  ]);
  // bob moves the output to docs/ again: an edit builds through the stream, with no caller
  await manifest("docs");
  await app.write(app.bob, `${SITE}/a.txt`, "edited\n");
  await until(async () => (await status(app))[0]?.state === "failed");
  expect((await status(app))[0]?.error).toMatch(/holds files no build wrote/);
  expect(await text(app, `${SITE}/docs/q3.txt`)).toBe("alice's private\n");
});

test("a full build after a build rebuilds over its own outputs", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  const { builds } = await app.ok<{ builds: BuildInfo[] }>(app.alice, Build, {
    project: "site",
    full: true,
  });
  expect(builds[0]?.state).toBe("ok");
  expect(await text(app, `${SITE}/build/a.txt`)).toBe("ONE\n");
  // and Clean still removes them
  await app.ok(app.alice, CleanBuild, { project: "site" });
  expect(await exists(app, `${SITE}/build/a.txt`)).toBe(false);
});

test("Clean right after the output moved removes nothing of the new folder that no build wrote", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  expect(await text(app, `${SITE}/build/a.txt`)).toBe("ONE\n");
  // bob's own file in docs/, then the output moves there, and Clean comes at once
  await app.write(app.bob, `${SITE}/docs/a.txt`, "never built\n");
  await app.write(
    app.alice,
    `${SITE}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER], output: "docs" }),
  );
  await app.ok(app.alice, CleanBuild, { project: "site" });
  expect(await text(app, `${SITE}/docs/a.txt`)).toBe("never built\n");
});

test("a glob rule from the mount on, set after a build, takes the narrowed output away too (#367)", async () => {
  const app = await project();
  await app.write(app.alice, `${SITE}/secret/x.txt`, "for alice only\n");
  await app.ok(app.alice, Build, { project: "site" });
  expect(await text(app, `${SITE}/build/secret/x.txt`)).toBe("FOR ALICE ONLY\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: "resource://*/site/secret/**", mode: "hidden", user: "bob" },
  ]);
  await until(
    async () =>
      !(await exists(app, `${SITE}/build/secret/x.txt`)) &&
      (await exists(app, `${SITE}/build/a.txt`)),
  );
  await until(async () => (await status(app))[0]?.state === "ok");
  expect(await exists(app, `${SITE}/build/secret/x.txt`)).toBe(false);
});

test("a rule set after a build takes the narrowed source's output away without another build (#367)", async () => {
  const app = await project();
  await app.write(app.alice, `${SITE}/x.txt`, "for alice only\n");
  await app.ok(app.alice, Build, { project: "site" });
  expect(await text(app, `${SITE}/build/x.txt`)).toBe("FOR ALICE ONLY\n");
  // alice hides x.txt from bob: no edit, no Build command follows
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/x.txt`, mode: "hidden", user: "bob" },
  ]);
  // built again without it
  await until(
    async () =>
      !(await exists(app, `${SITE}/build/x.txt`)) && (await exists(app, `${SITE}/build/a.txt`)),
  );
  await until(async () => (await status(app))[0]?.state === "ok");
  expect(await exists(app, `${SITE}/build/x.txt`)).toBe(false);
  expect(await text(app, `${SITE}/build/a.txt`)).toBe("ONE\n");
});

/** alice's own file in the output folder, hidden from bob, and bob's source of that name: its
 * output is left unbuilt (#373). */
async function kept() {
  const app = await project();
  await app.ok(app.alice, Build, { project: "site" });
  await app.write(app.alice, `${SITE}/build/q3.txt`, "alice's\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/build/q3.txt`, mode: "hidden", user: "bob" },
  ]);
  await app.write(app.bob, `${SITE}/q3.txt`, "bob's\n");
  await until(async () => (await problems(app, app.alice)).length > 0);
  // the build settled (its record saved): Build waits for the run under way
  await app.ok(app.alice, Build, { project: "site" });
  return app;
}

const problems = async (app: App, token: string) =>
  (await app.ok<{ problems: ProjectProblem[] }>(token, ListProblems, { project: "site" })).problems;

const removeFile = (app: App, uri: string) =>
  app.ok(app.alice, { id: "system.files/delete" }, { uri, confirm: false });

test("an output left unbuilt is built once the file in its way is removed, its warning gone (#411)", async () => {
  const app = await kept();
  expect(await text(app, `${SITE}/build/q3.txt`)).toBe("alice's\n");
  // alice removes her file: the change stream builds bob's output there, with no Build command
  await removeFile(app, `${SITE}/build/q3.txt`);
  await until(async () => (await exists(app, `${SITE}/build/q3.txt`)) || undefined);
  await until(async () => (await text(app, `${SITE}/build/q3.txt`)) === "BOB'S\n");
  await until(async () => (await problems(app, app.alice)).length === 0);
  expect((await status(app))[0]).toMatchObject({ state: "ok", problems: 0 });
});

test("an output left unbuilt is remembered after the runtime sleeps, and built on Build once free (#411)", async () => {
  const app = await kept();
  await app.h.sleep();
  // the warning is read back with no build
  expect(await problems(app, app.alice)).toEqual([
    expect.objectContaining({ path: "build/q3.txt", severity: "warning" }),
  ]);
  expect(await problems(app, app.bob)).toEqual([]);
  // removed while nothing listens (a fresh wake: no build ran yet): Build looks again
  await app.h.sleep();
  await removeFile(app, `${SITE}/build/q3.txt`);
  await app.ok(app.alice, Build, { project: "site" });
  expect(await text(app, `${SITE}/build/q3.txt`)).toBe("BOB'S\n");
  expect(await problems(app, app.alice)).toEqual([]);
});

test("Clean forgets an output left unbuilt: no stale warning after it (#411)", async () => {
  const app = await kept();
  await app.ok(app.alice, CleanBuild, { project: "site" });
  expect(await problems(app, app.alice)).toEqual([]);
  await app.h.sleep();
  expect(await problems(app, app.alice)).toEqual([]);
  expect(await text(app, `${SITE}/build/q3.txt`)).toBe("alice's\n");
});

test("a project and files whose names an address reads otherwise are built and followed", async () => {
  const app = await start(["w"]);
  const folder = "resource://w/site %231";
  await app.write(
    app.alice,
    `${folder}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER] }),
  );
  await app.write(app.alice, `${folder}/a%23.txt`, "one\n");
  await app.write(app.alice, `${folder}/b 100%25.txt`, "two\n");
  await app.ok(app.alice, Build, { project: "site" });
  expect(await text(app, `${folder}/build/a%23.txt`)).toBe("ONE\n");
  // written again: read anew, not as it was kept
  await app.write(app.alice, `${folder}/a%23.txt`, "three\n");
  await until(async () => (await text(app, `${folder}/build/a%23.txt`)) === "THREE\n");
  // changed, and with a problem whose address leads to the file
  await app.write(app.alice, `${folder}/b 100%25.txt`, "an ERROR here\n");
  await until(async () => (await status(app))[0]?.state === "failed");
  expect(Object.fromEntries(runs)).toEqual({ "a#.txt": 2, "b 100%.txt": 2 });
  const { problems } = await app.ok<{ problems: ProjectProblem[] }>(app.alice, ListProblems, {});
  expect(problems[0]).toMatchObject({
    project: folder,
    uri: `${folder}/b 100%25.txt`,
    path: "b 100%.txt",
  });
});

test("a rule set after a build reaches a project whose folder's name an address reads otherwise (#367)", async () => {
  const app = await start(["w"]);
  const folder = "resource://w/site %231";
  await app.write(
    app.alice,
    `${folder}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER] }),
  );
  await app.write(app.alice, `${folder}/secret/x.txt`, "for alice only\n");
  await app.write(app.alice, `${folder}/a.txt`, "one\n");
  await app.ok(app.alice, Build, { project: "site" });
  const output = `${folder}/build/secret/x.txt`;
  expect(await text(app, output)).toBe("FOR ALICE ONLY\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${folder}/secret`, mode: "hidden", user: "bob" },
  ]);
  await until(async () => !(await exists(app, output)));
});
