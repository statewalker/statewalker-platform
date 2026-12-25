# @statewalker/fragment.sandbox

Runs code nobody has reviewed, such as a user's or an agent's script, in an isolated iframe on a random origin with a CellB runtime of its own. The script reaches the system only through a broker in the page, within a grant the runtime's owner gives and the page shows: one folder, selected commands, and network access to selected origins, all empty by default.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.sandbox/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `grant` | Sandbox Grant | read |  |  |
| `set-grant` | Set Sandbox Grant | admin |  | `refused` |
| `show` | Sandbox | read |  |  |

**View types**

`org.statewalker.sandbox/sandbox`

**Menu items and keys**

- View: Sandbox (`show`)
- `system.workbench/activitybar`: Sandbox (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.sandbox/grants` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `grant`, `setGrant`.
- Client half (`../client/client.tsx`): the components `SandboxGrant`, `SandboxScript`; pages `runtime`.
- Assets: `frame.html`.

**Requires**

`runtime/views` (adapter)
<!-- provides:end -->

- `grant` answers the grant, its revision and the commands a sandbox may be offered. `set-grant` replaces the grant and needs the owner's level (`admin`): an editor may read the grant but not widen it, and a grant with any refused part is refused whole, keeping the old one: it fails `refused` (`{ reason }`). `show` opens the sandbox view, whose tab's title and icon are its view type's; it reloads when the grant changes (the server part announces `GrantChanged`). None is exposed to agents or MCP: a grant is the owner's to give.
- The grant (`src/grant.ts`, the entry `@statewalker/fragment.sandbox/grant`: `checkGrant`, `narrowing`, `inFolder`, `isGrantable`): a folder (a resource URI, `resource://notes/demo`, the sandbox's `/`), commands (only those exposed to agents, never a system fragment's nor the sandbox's own) and network origins (http(s) only). It is kept in the fragment's instance, one per app runtime, with a revision, reached only through the fragment's own `Grants` adapter (`src/grants.ts`, not in its api), which checks every grant it keeps (`checkGrant`) whoever reaches it.
- The view object `sandbox` (one per runtime), with its action `grant`, which the grant panel's Apply runs.
- A client half (`client/`):
  - `SandboxGrant`: the grant ("none" for each empty part), the offered commands as checkboxes (unchecked until granted), the folder and the origins, Apply (shadcn/ui through `@statewalker/core.ui.view-shadcn`);
  - `SandboxScript`: the sandbox's origin, a script, Run, and the sandbox's answer;
  - `src/origin.ts` (the entry `@statewalker/fragment.sandbox/origin`, which the notes' live cells use too): a random origin per sandbox, `sbx-<16 hex>.localhost` on the loopback, else the template in the page's `<meta name="sandbox-origin">` (`{id}` in its host name); never the page's origin. A host with such a template serves the page's files there and nothing else: no API, no login (the development server does so);
  - `frame.ts`: the iframe (`sandbox="allow-scripts allow-same-origin"`) on that origin, loading the asset `frame.html` (its CSP: `default-src 'none'; script-src 'self' blob:; connect-src 'none'; …`), handed two ports once it says it listens;
  - `runtime.ts` (the client entry `runtime`, built to `fragments/org.statewalker.sandbox/runtime.js`): the iframe's page; each run evaluates the script as a Worker module in CellB (`script.ts`) with one binding, `BROKER` (`call`, `listFiles`, `readFile`, `writeFile`), and the global `fetch` proxied by the broker;
  - `broker.ts`: the broker. `call` refuses a system command at once and sends the others to the runtime; `files.list`, `files.read`, `files.write` run `system.files` commands inside the granted folder (any `.` or `..` segment, with either slash, refused; each name percent-encoded into the URI, so `%2e%2e` is a name in the folder, never its parent); `fetch` goes only to granted origins, with `credentials: "omit"` and `redirect: "error"`; anything else is `unknown-operation`. Each grant narrows the page's token (`ClientContext.narrow`) with a `granted(<command>)` fact per command (the file commands only with a folder) and `check if operation("run"), command($c), granted($c)`; the old token is revoked once the new one is in force, and closing revokes the last.

A script is a Worker module:

```js
export default {
  async fetch(request, env) {
    const notes = await env.BROKER.call("org.statewalker.notes/list", {});
    const text = await env.BROKER.readFile("hello.txt"); // in the granted folder
    const status = (await fetch("https://api.example.org/data")).status; // a granted origin
    return Response.json({ notes, text, status });
  },
};
```

A refused call rejects with an error whose `code` says why: `forbidden` (outside the grant, or refused by the runtime), `not-found`, `bad-request`, `unknown-operation`. What the script throws itself is shown as its answer, with the status 500.

## Requires

- The runtime's `Views` (its `requires`).
- `@statewalker/core.sdk` (`./a2ui`; `./client`: `ClientContext.narrow`, `NarrowedLink`), `@statewalker/system.workbench` (its activity bar).
- For the client half: a page that gives `narrow` (`@statewalker/core.shell.browser`), `@statewalker/core.ui.view-shadcn`, React, `@statewalker/cellb` and `@statewalker/webrun-files-mem` (the iframe's runtime); a page served on the loopback (or a configured origin template) whose server answers the sandbox's origin too.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import notesRuntime from "@statewalker/fragment.notes";
import { ListNotes } from "@statewalker/fragment.notes/api";
import { server as notesServer } from "@statewalker/fragment.notes/server";
import sandboxRuntime from "@statewalker/fragment.sandbox";
import { GetGrant, SetGrant } from "@statewalker/fragment.sandbox/api";
import { server as sandboxServer } from "@statewalker/fragment.sandbox/server";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

// each fragment's two halves are built and loaded apart: pair them (a host's loader does the same)
const notes = withServer(notesRuntime, notesServer);
const sandbox = withServer(sandboxRuntime, sandboxServer);
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  notes,
  sandbox,
], { owner: "alice" });
await app.run(GetGrant); // { grant: { commands: [], network: [] }, revision: 0, offered: [{ id: "org.statewalker.notes/add", … }, …] }
await app.run(SetGrant, { folder: "resource://notes/demo", commands: [ListNotes.id], network: [] });
// { grant: { folder: "resource://notes/demo", commands: ["org.statewalker.notes/list"], network: [] }, revision: 1, … }
```

Its tests pair the halves by its package's entries and take its version from `package.json`: `await fragmentPackage(new URL("..", import.meta.url))` (`@statewalker/core.host.node/testing`); an application's catalog pairs them with `withServer(runtime, server, { version })`, as `apps/sandbox/catalog.ts` does. An application includes it by listing `org.statewalker.sandbox` in its `Application.fragments`, as the sandbox application (`apps/sandbox/application.ts`) does, with the notes fragment whose commands it offers. Its layout opens the sandbox view when the page starts; `window.statewalkerSandbox` holds the broker and the frame for the console (another origin's script cannot reach it).

## Test

- `tests/grant.test.ts`: the grant is empty by default, never names a system command nor the sandbox's own, takes a folder as a resource URI with no `.` or `..` segment and http(s) origins only; paths stay inside the folder, an encoded dot segment included; the narrowing is one fact per command and one check, every value a parameter.
- `tests/broker.test.ts`: the broker's port protocol against a fake runtime that decides every call with core.sdk/access's authorizer on the narrowed token: commands, re-issue and revocation, the folder, the network, unknown and malformed requests, closing.
- `tests/origin.test.ts`: a random `*.localhost` origin per sandbox on the loopback, a configured template elsewhere, never the page's origin. `tests/proxied-fetch.test.ts`: the proxied `fetch`, null-body statuses included.
- `tests/client.test.tsx` (jsdom): the client half and its runtime page, the grant panel (none, offered commands unchecked, Apply, a granted grant).
- `tests/contract.test.ts`: its id, no command is a tool, `set-grant` needs the owner's level, every command's title, output and descriptions, its tokens as plain data, byte for byte the tokens of the API before `declare(ID)` (`tests/fixtures/api-before.json`), its menu items as before, and the client half and asset are declared; the runtime half alone has no server part and no version, and its package pairs it with both.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files`, `org.statewalker.notes` and the fragment, Node, through the edge): the grant empty by default and offering only agents' commands; `set-grant` refusing system commands, the sandbox's own and unknown ones; only the owner sets it; the page's token narrowed to a grant runs the granted commands only, the file commands only with a folder; a revoked narrowed token is refused; an encoded dot segment stays a name inside the folder.
- In Chromium: `node scripts/run.ts browser` in `apps/sandbox`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.portable-text`](../org.statewalker.portable-text), [`apps/sandbox`](../../apps/sandbox).
<!-- layer:end -->

## Not covered yet

- **The folder and the network are the broker's to enforce.** The runtime's authorizer sees no resource for a command it runs, so the narrowed token names commands only; the folder and the origins are checked by the broker.
- **Every grant change adds a revoked token to the runtime's configuration.** The list grows with each change.
- **A sandbox can still navigate its own frame**, so it can leak what its grant gave it by loading another URL in its frame (top navigation and popups are blocked).
- **No CPU or memory limits**: a runaway script stalls its own iframe; closing the view closes it.
