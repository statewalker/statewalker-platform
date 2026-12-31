# Assistant

A personal assistant: a todo list, a tally, and a chat with an agent that can read and change
them. The agent runs each command under the user's Allow/Review/Ask/Block policy and calls the model
provider the user configured, with the key kept in the user's vault.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.assistant`, "Assistant", version 1.0.0.

**Fragments:** [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`org.statewalker.tally`](../../fragments/org.statewalker.tally), [`system.agents`](../../fragments/system.agents), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.planner`](../../fragments/org.statewalker.planner).

**Opens on:** `org.statewalker.chat/sessions` (column), `org.statewalker.chat/start`, `org.statewalker.todos/show` (aside), `org.statewalker.tally/show` (aside).

**Hosts:** `browser`.
<!-- provides:end -->

- The todo list ([`org.statewalker.todos`](../../fragments/org.statewalker.todos)): add, list
  and clear todos; agents may list and add them but never clear them.
- The tally ([`org.statewalker.tally`](../../fragments/org.statewalker.tally)): a counter kept
  in its server part, with +1 and Reset.
- Agent sessions ([`org.statewalker.assistant`](../../fragments/org.statewalker.assistant)):
  each member has their own sessions; a session's tools are the commands exposed to agents,
  reads run at once, writes ask the user, and a blocked level never asks. An agent can ask the
  user a question.
- Tools of outside MCP servers for those agents
  ([`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers)): the owner adds a
  server for everyone, a member one for themselves (View, MCP servers).
- Agents on statewalker-ai's harness ([`system.agents`](../../fragments/system.agents)): on every
  host but plain Node, a member's turn runs on the harness, under the owner's model and the key
  in her vault, with the same tools, policy and approvals. On plain Node, or before the owner
  chose a model, a turn says why it cannot run.
- An agent plugin ([`org.statewalker.planner`](../../fragments/org.statewalker.planner)): its
  instructions and skill are in every session.

Its page opens on the chat; the todos and the tally, at its right, wait for their icons in the bar.
`node scripts/run.ts screenshots` takes its views on the browser host at deviceScaleFactor 2:
[at start](tests/screenshots/1-start.png), [in use](tests/screenshots/2-in-use.png) (two
todos, the tally at 2) and
[at phone width](tests/screenshots/3-phone.png). Every view is a surface of the runtime's view
objects, drawn from A2UI by the platform's page. Each tab shows its view type's title and
icon, and on a phone the layout's first view,
the chat, is in front.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/assistant.app^..." run build`.
- Chromium for `node scripts/run.ts browser` and `screenshots`:
  `pnpm exec playwright-core install chromium`.
- A model: the owner sets `system.agents`' `provider`, `endpoint` and `model` and runs
  `system.agents/set-provider-key`, which keeps the key in her vault. The tests need no key:
  `tests/agents.test.ts` serves statewalker-ai's scripted model.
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
  and add them but never clear them (A1). The tally counted in its server part (A2). The
  agents' tools are the commands exposed to agents, and on plain Node a turn says it cannot run
  (A3). An agent's question through ask-user (A4). What the open views show (A7). Each member's
  own chat, with questions reaching only that member.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `tests/agents.test.ts`, on CellB on Node and on Bun, workerd, Cloudflare (`wrangler dev`) and
  CellB in a page: CellB on Node and workerd as it is, the others in CI's `apps` matrix
  (`AGENTS_HOSTS` names the hosts): a member's turn on the harness, on statewalker-ai's
  scripted model with the owner's key from her vault; the planner's instructions are the agent's
  (A6) and the todos' clear is not its tool; a read tool runs; a write asks alice in a dialog and
  runs once she allows it.

These run on Node (the in-process host) in the `ci` job, with every package. Each of its
fragments is also tested through its commands on a test application of its own, in its
package's `tests/app.test.ts`: assistant, planner, tally, todos.

`node scripts/run.ts browser` (the CI job `assistant (browser)`) opens its page on the browser
host and checks its layout: the chat, the todos and the tally opened at its right by their icons; at
phone width, the chat in front.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host`](../../packages/core.host), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.planner`](../../fragments/org.statewalker.planner), [`org.statewalker.tally`](../../fragments/org.statewalker.tally), [`org.statewalker.todos`](../../fragments/org.statewalker.todos), [`system.agents`](../../fragments/system.agents), [`system.help`](../../fragments/system.help), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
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
