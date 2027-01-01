# @statewalker/core.host.node

Runs an application inside one Node process: for its tests, for a development server, or for a small server of your own. There is nothing else to install or start. Its data stays in memory, or in a directory where a restart finds it again. Most people meet this package through `testApplication`, which gives a fragment's tests a complete running application in one line.

## Provides

| Entry | What you use it for |
| --- | --- |
| `./testing` | `testApplication(fragments, options?)`: a small application of the fragments you name, running and ready to call. `fragmentPackage(dir)`: a fragment package's two halves, paired as they are published. `upgradeKeeps(fragments, options)`: fails when an upgrade loses the fragment's data |
| `./testing-worker` | The same as `./testing` in a Worker without Node, a browser tab's included: its SQLite is WebAssembly (`useSqlite(module)`), in memory, and a bundler gives the package's modules (`packageOf`). [`org.statewalker.build-tests`](../../fragments/org.statewalker.build-tests/README.md) runs a project's tests with it |
| `.` | `localHost(catalog, options?)`: the host itself, for an application's own tests and servers |
| `./backends` | Importing it lets projects live in a directory of this machine: `{ backend: "node", root: "/absolute/path" }`. Files changed by other programs are noticed |

### `testApplication`

| Option | Meaning |
| --- | --- |
| `owner` | Who owns the runtime |
| `settings` | Values for the fragments' settings |
| `offered` | Fragments that can be installed but are not at the start |
| `messages` | Texts the application rewords |

It returns `run(Command, args)` as the owner and `runAs(user, Command, args)` as someone else, `call` and `callAs` for the runtime's other methods, `connect(user?)` for a page's connection, `sleep()` to put everything to sleep, and the `host` below it.

### `localHost`

| Option | Meaning |
| --- | --- |
| `data` | A directory to keep everything in. Without it, memory |
| `debug` | Turns on the debug routes |
| `env` | More variables for the Worker |
| `shipped` | The folder of the application's [shipped files](../../docs/reference/core.sdk.md#shipped-files). Without it, or where it does not exist, there are none |
| `bindings` | What the host gives to fragments that ask for it, such as a Worker Loader. None by default |

| Result | Does |
| --- | --- |
| `fetch(request, peer?)` | Answers an HTTP request, as a server would |
| `login(user)` | A session token, for development |
| `connect(runtime, kind?)`, `connectWith(token, runtime, kind?)` | A page's connection, without and with a token check |
| `api(kind, name, method, …args)` | Calls a cell directly |
| `sleep()` | Drops every idle object from memory; the next call wakes it from its storage |
| `alarms()`, `runAlarms(now?)` | Lists the alarms, and rings those that are due. They also ring by themselves |
| `disk("<kind>:<name>")` | An object's SQL storage |
| `ready`, `env`, `close()` | Resolves once the host is up; its variables; stops it and keeps the data directory |

## Requires

- Node 24, with its built-in SQLite (`node:sqlite`).
- `@statewalker/cellb`: runs Durable Objects and Workflows on Node.
- `@statewalker/core.host` and `@statewalker/core.sdk`: the runtime and the fragments' model.
- `@statewalker/webrun-files-node`, for `./backends`.

## Use

### Test a fragment

```ts
import { command, defineFragment } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { testApplication } from "@statewalker/core.host.node/testing";

const ID = "org.example.echo";
const Echo = declare(ID).command("echo", {
  title: "Echo",
  access: "read",
  input: { text: s.string() },
  output: s.string(),
});
const echo = defineFragment({
  id: ID,
  contributes: [command(Echo, async (_ctx, { text }) => `echo: ${text}`)],
});

const app = await testApplication([echo]);
await app.run(Echo, { text: "hi" }); // "echo: hi"
```

Check that what a fragment stores survives a restart of its objects:

```ts
await app.run(Add, { by: 2 });
await app.sleep();
await app.run(Add, { by: 1 }); // 3
```

### Run an application

```ts
import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import { catalog } from "./catalog.ts";

const host = localHost(catalog, { data: "./data" });
await host.ready;

const token = await host.login("alice");
const response = await host.fetch(
  new Request("http://local/.well-known/host.json", {
    headers: { authorization: `Bearer ${token}` },
  }),
);
```

To serve the application's page as well, use [`devkit.app.node`](../devkit.app.node/README.md).

## Architecture

![One application on four hosts: Node and a browser tab with CellB, workerd, and Cloudflare; the catalog, the cells of core.host and the server parts are the same code, and each host brings what runs it and where its data is kept](../../docs/diagrams/core/hosts.svg)

On Node:

```
  tests, server ──► localHost ──► edge ──► AppRuntimeDO ──► FragmentDO, ProfileDO
                                            └──── Durable Objects on CellB, in this process
                                                         │
                                              node:sqlite: memory, or one file per object
```

- The host is thin. It wraps the cells of `core.host` in Durable Object classes and lets [CellB](https://www.npmjs.com/package/@statewalker/cellb), a runtime for them on Node, run those. What you test here is the code that runs on the other hosts.
- Every call between objects crosses a real RPC boundary, so a value that cannot be sent fails here too, not only in production.
- Objects sleep and wake as they do on Cloudflare. `sleep()` makes it happen when a test wants it.
- Workflows run on workerd's own engine. A workflow cut by a restart continues from its last finished step when the host has a data directory.

## Test

`pnpm test`, on Node 24:

- **The host**: data across a sleep and across a restart, alarms that wake an object, workflows that resume, isolation between runtimes and between fragments.
- **The runtime**, end to end: how commands are checked, errors over HTTP and MCP, an agent's limits, access lists and path rules, questions to a person, keyed instances, mounts and projects.
- **The archive store**, and `testApplication` itself.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Hosts**, layer 3 of 7: where the runtime runs: Node in process, workerd, Cloudflare and CellB, the browser.

- Builds on: [`core.host`](../core.host), [`core.sdk`](../core.sdk).
- Used by: [`devkit.app.node`](../devkit.app.node), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
