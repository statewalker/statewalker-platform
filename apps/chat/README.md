# Chat

Chat with an agent about your files, and ask questions of your wikis. Every top-level folder of a
project is a wiki the agent can search; answers quote and cite the sections they come from, and
the files open in the explorer and the Markdown, image and PDF viewers.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.chat`, "Chat", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`system.members`](../../fragments/system.members), [`system.explorer`](../../fragments/system.explorer), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.web-pages`](../../fragments/org.statewalker.web-pages), [`org.statewalker.charts`](../../fragments/org.statewalker.charts), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.ocr`](../../fragments/org.statewalker.ocr), [`system.agents`](../../fragments/system.agents), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.summaries`](../../fragments/org.statewalker.summaries), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.jobs`](../../fragments/system.jobs), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.reports`](../../fragments/org.statewalker.reports).

**Opens on:** `org.statewalker.chat/sessions` (column), `org.statewalker.chat/start`, `system.explorer/show-explorer` (side), `org.statewalker.wiki/show` (aside).

**Hosts:** `browser`.
<!-- provides:end -->

- Agent sessions ([`org.statewalker.chat`](../../fragments/org.statewalker.chat)), each turn run
  by [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant) on statewalker-ai's
  agents ([`system.agents`](../../fragments/system.agents)), under the model the owner chose:
  sessions are kept apart per member, renamed and deleted, and their tools are the agent-exposed
  commands under the assistant's policy. Where no agents run (plain Node), a turn says so.
- Tools of outside MCP servers for those agents
  ([`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers)): the owner adds a
  server for everyone, a member one for themselves (View, MCP servers).
- The wikis ([`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), indexed by
  [`org.statewalker.search`](../../fragments/org.statewalker.search)): every top-level folder of
  a Project, indexed when searched and following its files. Search and ask are an agent's and
  MCP's reads, answering only what the caller may read; saving an answer is not. The wiki viewer
  asks, cites, saves and opens a source.
- The files, the explorer, and the Markdown, image and PDF viewers. A page or an answer draws a
  table file as a chart ([`org.statewalker.charts`](../../fragments/org.statewalker.charts)).
- A team in one workspace ([`system.members`](../../fragments/system.members), View > Team): an
  owner lets people in, by a link where the host has `AUTH_INVITES`, changes their role and takes
  access back at once. Everybody searches and asks over what they may read, and sees only their own
  chats. A viewer opens no chat (its agent works on files): that takes an editor. A viewer
  opens no file either: the Wiki and the Search views show them what was found.
- The model and its key are the owner's: members use them and never see the key. The key opens in
  a page of the owner's: after the host starts again, a question or a chat says that the vault is
  locked until the owner opens the application.

Its page opens on the explorer, the wiki and the chats. `node scripts/run.ts screenshots` takes
its views on the browser host at deviceScaleFactor 2: [at start](tests/screenshots/1-start.png),
[in use](tests/screenshots/2-in-use.png) (a wiki of two files, a chat, the wiki's answer quoting
and citing a section) and [at phone width](tests/screenshots/3-phone.png). Every view is a surface
of the runtime's view objects, drawn from A2UI by the platform's page and the fragments' client
halves. On a phone the layout's first view, the Files, is in front. Two known
limits: the Wiki view's list of wikis goes stale, and re-opening an
open chat doesn't bring it to the front.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/chat.app^..." run build`.
- Chromium for `node scripts/run.ts browser` and `screenshots`: the machine's Chrome if there is
  one, else Playwright's (`pnpm exec playwright-core install chromium`); `CHROME=/path` picks another.
- A model: on every host but plain Node, once the owner sets `system.agents`' model and key, a
  chat runs on statewalker-ai's harness; before that, or on plain Node, a chat's turn says why it
  cannot run. Without a model a wiki's answer quotes the sections found; with one it is that
  model's, on every host.

## Use

```sh
pnpm --filter "@statewalker/chat.app^..." run build   # the packages it uses, from the root
cd apps/chat
pnpm model            # once: the model of search by meaning, 67 MB into shipped/ (optional)
pnpm run ocr eng deu  # once: text recognition with its languages, 7 MB into shipped/ (optional)
pnpm build            # workerd/ and web/build/ (PDFium vendored)
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm test             # the application on the in-process host
pnpm browser          # its page on the browser host, as CI runs it
pnpm screenshots      # its views into tests/screenshots/
```

**On a server**, for a team: [the guide](server/README.md), from an empty machine to the first person, with backup,
restore and upgrade. The host is CellB on Node: one process and one folder, which runs all of the
Chat, agents and jobs included.

`pnpm serve [node|cellb|browser] [port]` serves its page for a person, on port 8080 unless given.
The page's runtime is `alice/chat`.

## Test

- `tests/chat-app.test.ts`: the application is the files application's fragments but the
  editors, plus chat and wiki.
- `tests/chat.test.ts`, on plain Node: sessions created, kept apart and surviving a sleep, a turn
  saying it cannot run; renamed and deleted, and not agents' tools; the sessions view and a
  session's view; the chat's language sidecar; each member's own sessions.
- `tests/wiki.test.ts`: every top-level folder is a wiki, indexed when searched and following its
  files; search is an agent's and MCP's read, answering only what the caller may read; the wiki
  viewer asks, cites, saves and opens a source; the wiki's language sidecar.
- `tests/wiki-ask.test.ts`: an answer quotes the sections found without a model, and is the
  owner's model's (system.agents' `Model`, on statewalker-ai's scripted model) once she sets one,
  keeping only verified citations; answers and reports saved, frozen and kept
  across a sleep; ask is an agent's and MCP's read, saving is not.
- `tests/team.test.ts`, on CellB on Node: an owner, an editor and a viewer; each searches and asks on
  the owner's model with nothing of a hidden folder in the answer or in what the model gets; chats
  apart; the host started again with the owner away; access taken back.
- `tests/real-model.test.ts`: a real model writes a site from two files; skipped unless
  `MODEL_ENDPOINT` names its endpoint (below).
- `tests/server.test.ts`: installed on a server by its own commands, copied while stopped and restored
  elsewhere: the same person signs in and gets the same citations.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.
- `tests/agents.test.ts`, on CellB on Node and workerd, and in CI's `apps` matrix on Bun, the page
  and Cloudflare (`AGENTS_HOSTS` names the hosts): each chat session is a harness session of its
  member, on statewalker-ai's scripted model with the owner's key from her vault. Sessions keep
  their own histories (a turn sends only its message), the wiki's instructions are the agent's and
  its search a tool it calls, a member sees and reaches only their own, and a session grown past
  the harness's budget is compacted and keeps answering.

These run on Node (the in-process host) in the `ci` job. `node scripts/run.ts browser` (the CI job
`chat (browser)`) opens its page on the browser host and checks its layout: the explorer, the wiki
and the chats. Its own fragments are also tested through their commands on test applications of
their own: `fragments/org.statewalker.chat` and `fragments/org.statewalker.wiki`, `tests/`.

### How well it answers

`tests/questions/` measures how well the application finds what answers a question, and what that costs.
`files/` holds 44 files that never change: notes, tables, Word, Excel and PDF documents, manuals and
code, in English and French. `questions.ts` asks 40 questions about them, each with the sections that
answer it and the words a right answer holds.

```sh
pnpm model                                    # once: the search by meaning takes part
node tests/questions/run.ts                   # the search alone, no model, about a minute
MODEL_ENDPOINT=http://127.0.0.1:8790/v1 node tests/questions/run.ts ask chat   # with a real model
MODEL_ENDPOINT=http://127.0.0.1:8790/v1 node tests/questions/run.ts summaries  # the search, before and after summaries
```

It prints a table: the share of the needed sections that were found and of the files that hold them
that were named, the first for each kind of question too, the
tokens read, the requests made and, with a model, how many answers were right. Any OpenAI-compatible
endpoint will do, such as the one below. Run it before and after a change to the search, the wiki's
`ask` or what an agent is told. It is no test of the suite: a change is judged by the two tables.

### With the Claude CLI as the model

`ai-claude-cli`, a package of [statewalker-ai](https://github.com/statewalker/statewalker-ai/tree/main/packages/ai-claude-cli),
is an OpenAI-compatible endpoint on your machine that hands each request to `claude -p`. It needs a
CLI that is signed in, uses the plan or key of whoever starts it, and is for your own tests and trials:
never serve other people through it.

```sh
pnpm --filter @statewalker/ai-claude-cli start --budget 2   # in statewalker-ai: at most about $2
MODEL_ENDPOINT=http://127.0.0.1:8790/v1 npx vitest run tests/real-model.test.ts   # here: a small site
```

`MODEL` names another model than `sonnet`, and `MODEL_KEY` a key for an endpoint that wants one. For the
application itself, run `pnpm serve cellb` on the same machine (on plain Node the chats have no agent,
and a page with the runtime in its tab cannot use the endpoint, which refuses web pages). Set the
provider to `openai`, its endpoint to that address, the model to `sonnet`, and the key to
`local-claude-cli-key`. Another key will do, but no common word or letter: the key is cut out of
whatever the model answers.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host`](../../packages/core.host), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.charts`](../../fragments/org.statewalker.charts), [`org.statewalker.chat`](../../fragments/org.statewalker.chat), [`org.statewalker.collections`](../../fragments/org.statewalker.collections), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.mcp-servers`](../../fragments/org.statewalker.mcp-servers), [`org.statewalker.ocr`](../../fragments/org.statewalker.ocr), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.reports`](../../fragments/org.statewalker.reports), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.sites`](../../fragments/org.statewalker.sites), [`org.statewalker.summaries`](../../fragments/org.statewalker.summaries), [`org.statewalker.web-pages`](../../fragments/org.statewalker.web-pages), [`org.statewalker.wiki`](../../fragments/org.statewalker.wiki), [`system.agents`](../../fragments/system.agents), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.help`](../../fragments/system.help), [`system.jobs`](../../fragments/system.jobs), [`system.l10n`](../../fragments/system.l10n), [`system.members`](../../fragments/system.members), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Layout

```
application.ts          chatApp: its fragments, brand, setting defaults and initial layout
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
scripts/server.ts       the Chat on a server: prepare, init, start, invite, backup, restore
server/                 the guide for a server, its systemd service and its Caddyfile
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/ (PDFium vendored); the application as devkit's hosts run it
scripts/run.ts          `browser`: its page opens on its layout; `serve [node|cellb|browser] [port]`: its
                        page for a person; `screenshots`: its views
tests/                  the application on the in-process host; tests/screenshots/ its views
```
