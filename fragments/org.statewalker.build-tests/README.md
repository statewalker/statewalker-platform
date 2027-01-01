# @statewalker/fragment.build-tests

Runs a project's tests with Vitest inside the platform, in a browser tab as on a server, without Node or npm. After an edit it runs only the test files that the edit reaches, once the project's other builders have finished. What fails is a problem at its file and line, a row of the Tests view, and the answer of a command an agent can call.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.build-tests/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `run` | Run All Tests | write | agent, mcp | `not-found` |
| `list` | Tests: Results | read | agent, mcp | `not-found` |
| `show` | Tests | read |  |  |

**View types**

`org.statewalker.build-tests/tests`

**Menu items and keys**

- `run`: Run All Tests (`run`)
- View: Tests (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.build-tests/state` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |
| `system.files/nature` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `rpc`, `run`.
- Client half (`../client/client.tsx`): the components `TestsPanel`.
- Host bindings (its server part's context): `ctx.loader`, `ctx.shipped`.

**Requires**

`system.l10n/api` (adapter), `system.files/nature` (adapter), `system.files/project` (adapter), `org.statewalker.build/build` (command), `runtime/views` (adapter)
<!-- provides:end -->

It is a builder of `org.statewalker.build`. A project has it once it holds a file named like `sum.test.ts` or `sum.spec.tsx` (TypeScript, JavaScript or JSX), or when its manifest names `org.statewalker.build-tests`, with these options:

| Option | Default | What it does |
| --- | --- | --- |
| `npm` | `true` | Takes packages that the project's `node_modules` lacks from the npm registry, at the ranges of its `package.json` |
| `timeout` | `5000` | How long one test may take, in milliseconds. A whole file has 60 seconds, unless its code never yields on a host that runs loaded Workers in its own thread |

What happens on each edit:

1. The project's other builders run, and a preview takes what they built. A failing test never holds that back.
2. If one of them failed, no test runs: its error is the one to read first.
3. Otherwise the test files that import the edited file, directly or through others, run again. The others keep their last result.
4. An edit that comes meanwhile ends the run after the file it is in. What is left runs over the newer sources. A run that was asked for (`RunTests`) answers once that is done; `running: true` in an answer says that some results are from before the last edit.

Each test file runs in a Worker of its own, which the host's Worker Loader starts and ends. That Worker has no network, no binding and no storage, so a test reaches nothing of the people's files or of the platform, and leaves nothing for the next one.

The test files import `vitest` as usual: `test`, `describe`, `expect`, `vi`, the hooks, tables, fake timers and inline snapshots work. These do not:

- `vi.mock` of a module, and snapshot files.
- A page's DOM (`jsdom`, a browser environment).
- What only Node has: the disk, processes, a server. A platform fragment's own tests are the exception, below.
- The project's `vitest.config.ts`, which is not read.

### The tests of a platform fragment

A fragment's test files run as they are in its repository. They import the platform (`@statewalker/core.sdk`, the `system.*` fragments) and `@statewalker/core.host.node/testing`, and get:

- `testApplication(fragments, options?)`: a whole application in the test's own Worker, with its objects, their storage and their workflows. Its data is in memory and goes with the test.
- `fragmentPackage(new URL("..", import.meta.url))`: the project's own fragment, from the entries of its `package.json`.
- `upgradeKeeps(fragments, options)`: the check that an upgrade loses no data.

The `shipped` option is refused, as it names a folder of the disk.

The application ships what this takes (15 MB): the folder `src/generated/platform/`, which this package's build makes, as `shipped/org.statewalker.build-tests/`. Without it, `@statewalker/*` imports are looked for like any other package.

## Requires

- `@statewalker/fragment.build` (`Build`, `Builder`, `./builder`), and `@statewalker/fragment.build-bundle` (`./esbuild`): a host other than Node sets esbuild up in its entry, as for that builder.
- A Worker Loader of the host (`bindings: { loader: true }`; `worker_loaders` in `wrangler.jsonc`). Where there is none, as on plain Node, each test file says so.
- `@statewalker/system.files`, `@statewalker/system.l10n`, and `@statewalker/webrun-bundler`, `@statewalker/webrun-builder`, `@statewalker/webrun-files`.

## Use

Write the project with its tests, run them, and read what they say:

```ts
import { ListTests, RunTests } from "@statewalker/fragment.build-tests/api";
import { WriteFile } from "@statewalker/system.files/api";

// app: a test application with this fragment and those it requires
const write = (path: string, text: string) =>
  app.run(WriteFile, { uri: `resource://notes/sums/${path}`, text });

await write(".project/manifest.json", JSON.stringify({ name: "sums" }));
await write("src/sum.ts", "export const sum = (a: number, b: number) => a + b;\n");
await write("tests/sum.test.ts", `
import { expect, test } from "vitest";
import { sum } from "../src/sum.ts";
test("adds", () => expect(sum(1, 2)).toBe(3));
`);

await app.run(RunTests, { project: "sums" });
// { passed: 1, failed: 0, skipped: 0, running: false, files: [{ path: "tests/sum.test.ts", state: "pass", … }] }

// after an edit the tests it reaches run by themselves
await write("src/sum.ts", "export const sum = (a: number, b: number) => a - b;\n");
await app.run(ListTests, { project: "sums", failed: true });
// files[0].tests[0].failures[0]: { message: "expected -1 to be 3 …", path: "tests/sum.test.ts", line: 4, … }
```

A test of a fragment starts an application of it:

```ts
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { expect, test } from "vitest";
import { AddItem, ListItems } from "../src/api.ts";

const own = await fragmentPackage(new URL("..", import.meta.url));

test("keeps the list", async () => {
  const app = await testApplication([own]);
  const item = await app.run(AddItem, { text: "Bread" });
  await app.sleep();
  expect(await app.run(ListItems)).toEqual({ items: [item] });
});
```

A person has the same in the Tests view (View › Tests) and under Run › Run All Tests. A failure there opens its line.

## Test

`pnpm test`:

- **Runs** (`tests/runs.test.ts`, on workerd with its Worker Loader): what Vitest gives, only the files an edit reaches, the place of a failure, a file that throws, does not compile or takes too long, no network and no binding, the order after the other builders, a run that ends on a newer edit.
- **The view** (`tests/client.test.tsx`), **places** by the source map, the translations and the contract.

`apps/code-studio`'s `tests/fragment-tests.test.ts` runs the tests of `org.statewalker.hello` on workerd, on CellB and in a browser tab, and its `node scripts/run.ts browser` runs a project's tests in a browser tab.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`org.statewalker.developer`](../org.statewalker.developer), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
