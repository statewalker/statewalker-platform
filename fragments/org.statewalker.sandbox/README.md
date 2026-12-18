# @statewalker/fragment.sandbox

The fragment `org.statewalker.sandbox`: code nobody reviewed (a user's or an agent's script) runs in an iframe on a random origin with a CellB runtime of its own, and reaches the system only through a broker in the page, over a `MessagePort`, within a grant that is empty by default and shown on the page: one folder, selected commands, proxied network to selected origins. The broker's commands and files go to the app runtime under the page's token narrowed to the grant, so the runtime's authorizer refuses what the grant does not name. It is statewalker-platform's old `apps/sandbox` demo rebuilt on the platform (statewalker/statewalker-root#848; ADR `2026-11-19-code-kinds-and-trust` in statewalker-root).

## Provides

- Commands, `org.statewalker.sandbox/<local>`: `grant` (the grant, its revision and the commands a sandbox may be offered), `set-grant` (the owner's level: replaces the grant, refused whole when any part is), `show` (the sandbox view). None is exposed to agents or MCP: a grant is the owner's to give.
- The grant (`src/grant.ts`, the entry `@statewalker/fragment.sandbox/grant`: `checkGrant`, `narrowing`, `inFolder`, `isGrantable`): a folder (a resource URI, `resource://notes/demo`, the sandbox's `/`), commands (only those exposed to agents, never a system fragment's nor the sandbox's own) and network origins (http(s) only). It is kept in the fragment's instance, one per app runtime, with a revision.
- The view object `sandbox`, of the view type `org.statewalker.sandbox/sandbox`, and its action `grant`. Menus: View › Sandbox and the activity bar's Sandbox.
- A client half (`client/`):
  - `SandboxGrant`: the grant ("none" for each empty part), the offered commands as checkboxes (unchecked until granted), the folder and the origins, Apply (shadcn/ui through `@statewalker/ui.view.shadcn`);
  - `SandboxScript`: the sandbox's origin, a script, Run, and the sandbox's answer;
  - `origin.ts`: a random origin per sandbox, `sbx-<16 hex>.localhost` on the loopback, else the template in the page's `<meta name="sandbox-origin">` (`{id}` in its host name); never the page's origin;
  - `frame.ts`: the iframe (`sandbox="allow-scripts allow-same-origin"`) on that origin, loading the asset `frame.html` (its CSP: `default-src 'none'; script-src 'self' blob:; connect-src 'none'; …`), handed two ports once it says it listens;
  - `runtime.ts` (the client entry `runtime`, built to `fragments/org.statewalker.sandbox/runtime.js`): the iframe's page; each run evaluates the script as a Worker module in CellB with one binding, `BROKER` (`call`, `listFiles`, `readFile`, `writeFile`), and the global `fetch` proxied by the broker;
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

A refused call rejects with an error whose `code` says why: `forbidden` (outside the grant, or refused by the runtime), `not-found`, `bad-request`, `unknown-operation`.

## Requires

- `@statewalker/core.kernel` (`./a2ui`; `./client`: `ClientContext.narrow`, `NarrowedLink`), `@statewalker/system.workbench` (its menus).
- For the client half: a page that gives `narrow` (`@statewalker/core.page.browser` through `@statewalker/core.workbench.view-shadcn`), `@statewalker/ui.view.shadcn`, React, `@statewalker/cellb` and `@statewalker/webrun-files-mem` (the iframe's runtime); a page served on the loopback (or a configured origin template) whose server answers the sandbox's origin too.
- The token in its `requires`: `Views`.

## Use

The sandbox application (`apps/platform-model/apps/sandbox.ts`) includes it, with the notes fragment whose commands it offers. Its layout opens the sandbox view when the page starts (`layout`, statewalker-platform#340); `window.statewalkerSandbox` holds the broker and the frame for the console (another origin's script cannot reach it).

Not covered yet:
- **The folder and the network are the broker's to enforce.** The runtime's authorizer sees no resource for a command it runs, so the narrowed token names commands only; the folder and the origins are checked by the broker.
- **Every grant change adds a revoked token to the runtime's configuration.** The list grows with each change.
- **A sandbox can still navigate its own frame**, so it can leak what its grant gave it by loading another URL in its frame (top navigation and popups are blocked).
- **No CPU or memory limits**: a runaway script stalls its own iframe; closing the view closes it.

## Test

`tests/grant.test.ts`: the grant (empty by default, no system command nor the sandbox's own, a folder as a resource URI without `..`, http(s) origins only) and the narrowing (one parameter per command, never Datalog text). `tests/broker.test.ts`: the broker's port protocol against a fake runtime that decides every call with core.access's authorizer on the narrowed token (commands, re-issue and revocation, the folder, the network, the raw port, closing). `tests/origin.test.ts`, `tests/proxied-fetch.test.ts`. `tests/client.test.tsx` (jsdom): the grant panel, its Apply, and no sandbox without `narrow`. `tests/contract.test.ts`. The fragment on its own test application (the notes, the files, system.l10n, system.workbench; `@statewalker/core.host.node/testing`), through the edge: `tests/app.test.ts`; in Chromium: `node scripts/run.ts browser` in apps/platform-model. `pnpm test`.
