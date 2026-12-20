# Chat

Chat with an agent about your files, and ask questions of your wikis. Every top-level folder of a
project is a wiki the agent can search; answers quote and cite the sections they come from, and
the files open in the explorer and the Markdown, image and PDF viewers.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.chat`, "Chat", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.explorer`](../../fragments/system.explorer), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`system.agents`](../../fragments/system.agents), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki).

**Opens on:** `system.explorer/show-explorer`, `org.statewalker.chat/sessions`, `org.statewalker.wiki/show`.

**Hosts:** `browser`, `node`, `workerd`.
<!-- provides:end -->

- Agent sessions ([`org.statewalker.chat`](../../fragments/org.statewalker.chat)), each turn run
  by [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant) through
  [`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy): sessions are kept
  apart per member, renamed and deleted, and their tools are the agent-exposed commands under the
  assistant's policy.
- The wikis ([`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), indexed by
  [`org.statewalker.search`](../../fragments/org.statewalker.search)): every top-level folder of
  a Project, indexed when searched and following its files. Search and ask are an agent's and
  MCP's reads, answering only what the caller may read; saving an answer is not. The wiki viewer
  asks, cites, saves and opens a source.
- The files, the explorer, and the Markdown, image and PDF viewers.

Its page opens on the explorer, the wiki and the chats. `node scripts/run.ts screenshots` takes
its views on the browser host at deviceScaleFactor 2: [at start](tests/screenshots/1-start.png),
[in use](tests/screenshots/2-in-use.png) (a wiki of two files, a chat, the wiki's answer quoting
and citing a section) and [at phone width](tests/screenshots/3-phone.png). Every view is a surface
of the runtime's view objects, drawn from A2UI by the platform's page and the fragments' client
halves. On a phone the layout's first view, the Files, is in front. Two gaps are filed as
statewalker/statewalker-platform#347: the Wiki view's list of wikis goes stale, and re-opening an
open chat doesn't bring it to the front.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/chat.app^..." run build`.
- Chromium for `node scripts/run.ts browser` and `screenshots`: the machine's Chrome if there is
  one, else Playwright's (`pnpm exec playwright-core install chromium`); `CHROME=/path` picks another.
- No model key: on every host but plain Node, once the owner sets `system.agents`' model and key,
  a chat runs on statewalker-ai's harness. Without a provider, a chat runs on the fake model and a wiki's answer quotes the
  sections found. Once the owner sets `system.agents`' model and key, the wiki's answer is that
  model's, on every host.

## Use

```sh
pnpm --filter "@statewalker/chat.app^..." run build   # the packages it uses, from the root
cd apps/chat
pnpm build            # workerd/ and web/build/ (EmbedPDF vendored)
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm test             # the application on the in-process host
pnpm browser          # its page on the browser host, as CI runs it
pnpm screenshots      # its views into tests/screenshots/
```

`pnpm serve [node|cellb|browser] [port]` serves its page for a person, on port 8080 unless given.
The page's runtime is `alice/chat`.

## Test

- `tests/chat-app.test.ts`: the application is the files application's fragments but the
  editors, plus chat and wiki; a chat's agent, on the user's provider, is told about the wikis
  and searches them.
- `tests/chat.test.ts`: sessions created, kept apart and surviving a sleep; their tools the
  agent-exposed commands under the assistant's policy; renamed and deleted; the sessions view and
  a session's view; the chat's language sidecar; each member's own sessions.
- `tests/wiki.test.ts`: every top-level folder is a wiki, indexed when searched and following its
  files; search is an agent's and MCP's read, answering only what the caller may read; the wiki
  viewer asks, cites, saves and opens a source; the wiki's language sidecar.
- `tests/wiki-ask.test.ts`: an answer quotes the sections found without a model, and is the
  owner's model's (system.agents' `Model`, on statewalker-ai's scripted model) once she sets one,
  keeping only verified citations; answers and reports saved, frozen and kept
  across a sleep; ask is an agent's and MCP's read, saving is not.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `tests/agents.test.ts`, on CellB on Node and workerd, and in CI's `apps` matrix on Bun, the page
  and Cloudflare (`AGENTS_HOSTS` names the hosts): each chat session is a harness session of its
  member, on statewalker-ai's scripted model with the owner's key from her vault. Sessions keep
  their own histories (a turn sends only its message), a member sees and reaches only their own,
  and a session grown past the harness's budget is compacted and keeps answering.

These run on Node (the in-process host) in the `ci` job. `node scripts/run.ts browser` (the CI job
`chat (browser)`) opens its page on the browser host and checks its layout: the explorer, the wiki
and the chats. Its own fragments are also tested through their commands on test applications of
their own: `fragments/org.statewalker.chat` and `fragments/org.statewalker.wiki`, `tests/`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 8 of 8: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.app-runtime`](../../packages/core.app-runtime), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.kernel`](../../packages/core.kernel), [`core.page.browser`](../../packages/core.page.browser), [`core.workbench.view-shadcn`](../../packages-react/core.workbench.view-shadcn), [`devkit.app-shell.node`](../../packages/devkit.app-shell.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.agents`](../../fragments/system.agents), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Layout

```
application.ts          chatApp: its fragments, brand, setting defaults and initial layout
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/ (EmbedPDF vendored); the application as devkit's hosts run it
scripts/run.ts          `browser`: its page opens on its layout; `serve [node|cellb|browser] [port]`: its
                        page for a person; `screenshots`: its views
tests/                  the application on the in-process host; tests/screenshots/ its views
```
