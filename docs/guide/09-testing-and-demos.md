---
description: "How a fragment is tested: contract tests of its api, app tests on a minimal application through the real edge with testApplication and fragmentPackage, views driven by a Subscriber, and an application's scenario on every host; then the demos and the command that runs each, checked."
---

# Testing and demos

A fragment is tested the way it runs: through the edge, signed in as a member, its commands and
views driven by the same calls a page or an agent makes, its server part in a real instance that
sleeps and wakes. Three levels do it. Contract tests read the fragment's `api.ts` and its declared
contributions, with no host. App tests put the fragment on a minimal application in process. A
scenario runs an application's steps on every host, Node to Cloudflare. After this page you can
write each kind for your fragment and run every demo of the platform. Every command below was run
for this page; the outputs are real.

![The lanes of the overview for a test: a test, a subscriber and a scenario stand where clients are; the edge is the real one, in process, with a development login per user; the app runtime runs a minimal application; server parts run in a CellB instance; no archive: halves are imported from source](../diagrams/guide/09-test-harness.svg)

*Level 2: zooms into the clients and edge lanes of the [overview](01-architecture.md) (level 0); a test in place of the clients.*

The diagram keeps the lanes of the [overview](01-architecture.md). In a test nothing is mocked between
the lanes: the test is a client, `host.fetch` is the edge, and the server parts run in CellB's
Durable Objects in the same Node process. What changes is at the ends: the clients are a test and
a `Subscriber`, and the halves are imported from source, paired by `fragmentPackage`.

## Contract tests

**Status: today.**

A contract test checks what other fragments, agents and the catalog rely on: the id, the commands'
ids and exposure, the declared Workflows, the plain-data tokens. From
`fragments/org.statewalker.hello/tests/contract.test.ts`:

```ts
const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.hello, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.hello");
  expect(fragment.id).toBe(api.ID);
});
```

and further down:

```ts
test("every command declares its title, its output and descriptions", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
```

`fragmentPackage(dir)` pairs a package's halves by its entries, as a loader does
([loading and catalogs](08-loading-and-catalogs.md)): the runtime half from `.`, the server part
from `./server`, the version from `package.json`. So a test catches a half that reaches into the
other, which the import alone would hide.

## App tests: the fragment on a minimal application

**Status: today** for `testApplication` and `Subscriber`.

`testApplication(fragments, options)` makes an application of the fragments given, a host for it
in process (`localHost`), an app runtime owned by `options.owner`, and gives back calls through
the real edge. From `fragments/org.statewalker.hello/tests/app.test.ts`:

```ts
async function helloRuntime() {
  const app = await testApplication([l10n, workbench, hello], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("greet answers with the greeting setting and counts; the count survives a sleep", async () => {
  const { app, run } = await helloRuntime();
  expect(await run(Greet, { name: "Ada" })).toEqual({ message: "Hello, Ada!", count: 1 });
```

The list holds the fragment and what it requires (system.l10n for its texts, system.workbench for
its settings). What it gives back:

| Member | What it does |
| --- | --- |
| `run(command, args)`, `runAs(user, command, args)` | runs a command as the owner or another user, through the edge |
| `call(method, ...args)`, `callAs(user, method, ...args)` | a runtime method (`describe`, `install`, `tools`, `share`, …) |
| `connect(user?)` | a subscriber connection to the view hub, for a `Subscriber` |
| `sleep()` | every object goes to sleep; the next call wakes it from its storage |
| `host`, `runtime`, `application` | the host, the runtime's name, the application made |

`options.offered` adds fragments the catalog offers without including them, to test an install
while the app runs (`call("install", id)`).

A view is tested from a member's tab: `Subscriber` (from `@statewalker/core.host/testing`)
holds the A2UI models it receives, writes into their data and runs their actions. The next test
shows the server part's typed change reloading an open view:

```ts
test("the open Hello view shows a greeting run elsewhere, and its tab's title", async () => {
  const { app, run } = await helloRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowHello);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).title).toBe("Hello");
  await run(Greet, { name: "Ada" });
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1");
}, 60_000);
```

### An upgrade keeps the data

`upgradeKeeps(fragments, options)` (from `@statewalker/core.host.node/testing`) installs the
fragment, writes with `write`, reads with `read`, replaces the fragment over the same storage, and
fails unless `read` gives the same value and the open view still shows it. From
`fragments/org.statewalker.hello/tests/upgrade.test.ts`:

```ts
test("an upgrade keeps the greetings, and the open view shows them", () =>
  upgradeKeeps([l10n, workbench, hello], {
    write: (app) => app.run(Greet, { name: "Ada" }),
    read: (app) => app.run(CountGreetings),
    view: { open: ShowHello, shows: (model) => model.count === "Greetings so far: 1" },
  }));
```

By default the fragment is replaced by itself, which finds data that an instance keeps only in its
memory. Data kept in a variable of a module is found only on the built archive (the `archive`
project below), where the version after is loaded anew: on Node and in `workerd` both versions
are the same imported module, and the test passes. Give the earlier version's fragments as `from`
to test a change of the stored data.

### The same tests inside workerd

hello's `vitest.config.ts` is one line, the preset of
[devkit.app.node](../../packages/devkit.app.node/README.md): its test files run on Node
(`node`), inside workerd (`workerd`), and on the fragment's built archive installed in workerd
(`archive`).

```sh
cd fragments/org.statewalker.hello
npx vitest --project node        # while editing: runs again on each save
npx vitest run                   # before a pull request: the three projects
```

hello's other test files cover the rest of the guide: `adapters.test.ts` (acting as the caller or
as the runtime), `calls.test.ts`, `views.test.ts`, `schema-types.test.ts` and
`stored-state.test.ts`. Run them:

```sh
pnpm --filter "@statewalker/fragment.hello^..." run build   # once: the packages its tests import built
cd fragments/org.statewalker.hello && npx vitest run
```

Build the packages first: `fragmentPackage` imports core.sdk's built entries, and a test fails
with "Cannot find package '@statewalker/core.sdk/schema'" (or a missing export) when they are
stale.

## A scenario on every host

**Status: today.**

An application's scenario is one script of steps (`apps/<app>/scripts/scenario.ts`) that every
host runs: the same calls through the edge, a restart between steps, the views on a subscriber
connection. The app's tests run it in process (`apps/template/tests/scenario.test.ts`), and
`scripts/run.ts <host>` runs it on a real host: `node`, `workerd`, `cloudflare`, `cellb` (CellB
on Node), `bun` (CellB on Bun) and `browser` (CellB in a browser tab, driven by Playwright).

```sh
pnpm --filter "@statewalker/template.app^..." run build
cd apps/template && node scripts/run.ts workerd
```

Each server a run starts (workerd, `wrangler dev`, Bun, the browser's page) listens on a free port
the system hands out, so packages whose tests run at once never share one; the port below is one
such.

```text
Listening on http://127.0.0.1:41537
(no S3 at http://127.0.0.1:9000: Error; the S3 step is skipped)

1. An app runtime of the template; greet answers with the greeting setting and counts
   greeted Ada and Bob; a blank name refused

2. Sleep: the count is kept in the fragment's instance
Listening on http://127.0.0.1:41537
   2 greetings, the last Bob

3. The Hello view, on a subscriber connection
   typed Grace in the view: Hi, Grace! (3 greetings)

4. A greeting later is a job (a Workflow); a restart while it waits does not stop it
Listening on http://127.0.0.1:41537
   the job greeted Lin once after the restart (4 greetings)

5. The job is alice's in system.jobs: its log and progress, caught up from a stamp
   Greet Lin: complete, 1 of 1, its log line read once

6. A job that waits is cancelled at once, and greets nobody
   Greet Max: cancelled while it waited

7. The Jobs views on alice's page; a job that ends tells her
   her Jobs list, the job's view, and “Job “Greet Ann” is done”

OK: every step passed
```

`node`, `cellb`, `bun` and `browser` print the same steps and `OK: every step passed`. On Node 22
CellB warns that `AsyncLocalStorage` runs on `async_hooks` (slower, harmless); Node 24 has no
warning. The S3 step runs only with an S3 server at `127.0.0.1:9000`. `cloudflare` deploys with
`wrangler` and needs a Cloudflare account; it was not run for this page. The repository's run-on-hosts skill (`.claude/skills/run-on-hosts`)
has the details of each host.

## Examples

- **Access in an app test: notes.** `fragments/org.statewalker.notes/tests/app.test.ts` runs notes
  on its own test application with what it requires and checks, through the edge, what an agent,
  MCP, a reader and a stranger may do:

  ```ts
  test("agents and MCP reach list, add and remove; a reader lists, a stranger nothing", async () => {
  ```

- **An agent's view of files: system.files.** `fragments/system.files/tests/caller-files.test.ts`
  drives the files a caller may reach as an agent (`asAgent`) and checks that a folder copy takes
  only what the agent sees, which a test as the owner would never catch.

## The demos

Each application in `apps/` is a demo. Build its packages once
(`pnpm --filter "@statewalker/<app>.app^..." run build`), then run from its folder.
Each prints `OK` when every step passed:

| Application | What it shows | Command |
| --- | --- | --- |
| template | hello: a command, a view, a job, a setting | `node scripts/run.ts node` (or `workerd`, `cellb`, `bun`, `browser`) |
| template | its page in your browser | `node scripts/run.ts serve`, then open `http://127.0.0.1:8080/` |
| notes | the explorer, Markdown with its preview, PDFs, quick notes | `node scripts/run.ts node` |
| processes | state-machine processes: a run per keyed instance, its requests answered | `node scripts/run.ts node` |
| files | a file manager over every storage, S3 buckets among them, and its editors | `node scripts/run.ts node` |
| code-studio | a TypeScript project edited, built, previewed, kept in git | `node scripts/run.ts node` |
| file-sync | a folder shared with another peer, both copies kept in sync | `node scripts/run.ts node` |
| assistant | todos, a tally and an agent under the user's Allow/Review/Ask/Block policy | `node scripts/run.ts browser` |
| chat | an agent that answers from your files and wikis, with citations | `node scripts/run.ts browser` |
| sandbox | an untrusted script in an iframe, reaching only what you grant | `node scripts/run.ts browser` |
| peershare | local HTTP services shared with invited people | `node scripts/run.ts browser` |

assistant, chat, sandbox and peershare run only in the browser (they need a page); every app also
has `serve` (its page on `127.0.0.1:8080`) and `screenshots` (its views captured, for its
README). The site's pages Why, Architecture and Runs everywhere run the platform live in the
reader's tab on CellB.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `testApplication(fragments, { owner, settings, offered, messages })` | a minimal application, in process | `packages/core.host.node/src/testing.ts` | today |
| `fragmentPackage(dir)` | a package's halves, paired by its entries | `packages/core.host.node/src/testing.ts` | today |
| `upgradeKeeps(fragments, { from, write, read, view })` | fails when an upgrade loses data | `packages/core.host.node/src/testing.ts` | today |
| `fragmentConfig(url, { workerd, archive, node, testTimeout })` | the Vitest projects `node`, `workerd`, `archive` (`archive: false` leaves the last out) | `@statewalker/devkit.app.node/vitest` | today |
| `Subscriber` | a member's tab: models, writes, actions | `@statewalker/core.host/testing` | today |
| `contractProblems(api)` | commands missing a title, an output or descriptions | `packages/core.sdk/src/contract.ts` | today |
| `scripts/run.ts <host>` | an app's scenario on a host | each app's `scripts/run.ts` | today |
| hosts | `node`, `workerd`, `cloudflare`, `cellb`, `bun`, `browser` | `@statewalker/devkit.app.node/hosts` (`HOSTS`) | today |
