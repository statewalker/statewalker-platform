# Assistant

A personal assistant: a todo list, a tally, and a chat with an agent that can read and change
them. The agent runs each command under the user's Allow/Ask/Block policy and calls the model
provider the user configured, with the key kept in the user's vault.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.assistant`, "Assistant", version 1.0.0.

**Fragments:** [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`org.statewalker.tally`](../../fragments/org.statewalker.tally), [`system.agents`](../../fragments/system.agents), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy), [`org.statewalker.planner`](../../fragments/org.statewalker.planner).

**Opens on:** `org.statewalker.assistant/show`, `org.statewalker.todos/show` (aside), `org.statewalker.tally/show` (aside).

**Hosts:** `browser`, `node`, `workerd`.
<!-- provides:end -->

- The todo list ([`org.statewalker.todos`](../../fragments/org.statewalker.todos)): add, list
  and clear todos; agents may list and add them but never clear them.
- The tally ([`org.statewalker.tally`](../../fragments/org.statewalker.tally)): a counter kept
  in its server half, with +1 and Reset.
- Agent sessions ([`org.statewalker.assistant`](../../fragments/org.statewalker.assistant)):
  each member has their own sessions; a session's tools are the commands exposed to agents,
  reads run at once, writes ask the user, and a blocked level never asks. An agent can ask the
  user a question.
- Agents on statewalker-ai's harness ([`system.agents`](../../fragments/system.agents)): on every
  host but plain Node, a member's turn runs on the harness, under the owner's model and the key
  in her vault, with the same tools, policy and approvals.
- The model provider ([`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy)), where no harness runs:
  without a key and an endpoint, sessions run on a fake model; with both, each step goes to the
  provider with the owner's key, which no event carries.
- An agent plugin ([`org.statewalker.planner`](../../fragments/org.statewalker.planner)): its
  instructions and skill are in every session.

Its page opens on the chat, with the todos and the tally aside, right of it.
`node scripts/run.ts screenshots` takes its views on the browser host at deviceScaleFactor 2:
[at start](tests/screenshots/1-start.png), [in use](tests/screenshots/2-in-use.png) (two
todos, the tally at 2, a turn listing the agent's tools) and
[at phone width](tests/screenshots/3-phone.png). Every view is a surface of the runtime's view
objects, drawn from A2UI by the platform's page. Each tab shows its view's title with an icon,
given by the fragment's client half (`src/client.ts`), and on a phone the layout's first view,
the chat, is in front.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/assistant.app^..." run build`.
- Chromium for `node scripts/run.ts browser` and `screenshots`:
  `pnpm exec playwright-core install chromium`.
- No model key: without one, sessions on plain Node run on the fake model. To use a real
  provider there, set the `org.statewalker.model-proxy/endpoint` setting and run
  `org.statewalker.model-proxy/set-key`, which keeps the key in the user's vault. On the other
  hosts the owner sets `system.agents`' `provider`, `endpoint` and `model` and runs
  `system.agents/set-provider-key`.
- `wrangler` (a dev dependency) for the Cloudflare host of `tests/agents.test.ts`.

## Use

```sh
pnpm --filter "@statewalker/assistant.app^..." run build   # the packages it uses, from the root
cd apps/assistant
pnpm build                       # workerd/ and web/build/
pnpm serve                       # its page, the app runtime in this process (node scripts/run.ts serve)
pnpm serve browser               # its page, CellB in the tab; also `serve cellb [port]`
pnpm test                        # its tests on the in-process host
node scripts/run.ts browser      # its page on the browser host, as CI runs it
pnpm screenshots                 # its views into tests/screenshots/
```

`pnpm serve` prints the page's address (port 8080 unless given). The page's runtime is
`alice/assistant`.

## Test

- `tests/assistant.test.ts`: todos added, listed, cleared and kept across a sleep; agents list
  and add them but never clear them (A1). The tally counted in its server half (A2). A session's
  tools are the commands exposed to agents: reads run, writes ask the user, and a blocked level
  never asks (A3). An agent's question through ask-user (A4). What the open views show (A7). The
  planner's instructions and skill in every session (A6). Another fragment's turn on its own
  session (A8). Each member's own session, with approvals and questions reaching only that member.
- `tests/model-proxy.test.ts`: sessions stay on the fake model without a key and an endpoint;
  with both, each step goes to the provider with the key from the vault, which no event carries;
  an editor can neither redirect the owner's key nor loosen the owner's policy.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `tests/agents.test.ts`, on CellB on Node and on Bun, workerd, Cloudflare (`wrangler dev`) and
  CellB in a page: CellB on Node and workerd as it is, the others in CI's `apps` matrix
  (`AGENTS_HOSTS` names the hosts): a member's turn on the harness, on statewalker-ai's
  scripted model with the owner's key from her vault; a read tool runs; a write asks alice in a
  dialog and runs once she allows it.

These run on Node (the in-process host) in the `ci` job, with every package. Each of its
fragments is also tested through its commands on a test application of its own, in its
package's `tests/app.test.ts`: assistant, model-proxy, planner, tally, todos.

`node scripts/run.ts browser` (the CI job `assistant (browser)`) opens its page on the browser
host and checks its layout: the chat, with the todos and the tally aside, right of it; at phone
width, the chat in front.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 8 of 8: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.app-runtime`](../../packages/core.app-runtime), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.kernel`](../../packages/core.kernel), [`core.page.browser`](../../packages/core.page.browser), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`devkit.app-shell.node`](../../packages/devkit.app-shell.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy), [`org.statewalker.planner`](../../fragments/org.statewalker.planner), [`org.statewalker.tally`](../../fragments/org.statewalker.tally), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`system.agents`](../../fragments/system.agents), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Layout

```
application.ts          assistantApp: its fragments, brand, setting defaults and initial layout
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/; the application as devkit's hosts run it
scripts/run.ts          `browser`: its page opens on its layout; `serve [node|cellb|browser] [port]`: its
                        page for a person; `screenshots`: its views
tests/                  the application on the in-process host; tests/screenshots/ its views
```
