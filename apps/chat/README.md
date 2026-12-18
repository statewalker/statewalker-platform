# Chat

sandclaw's chat-mini and wiki-viewer on the platform (statewalker/statewalker-platform#313,
statewalker/statewalker-root#762 step 6): the files, the explorer and the viewers (Markdown,
images, PDF), plus agent sessions ([`org.statewalker.chat`](../../fragments/org.statewalker.chat),
each turn run by [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant) through
[`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy)) and the wikis
([`org.statewalker.wiki`](../../fragments/org.statewalker.wiki): every top-level folder of a
project, searched by the agent). Moved out of `apps/platform-model` into a folder of its own by
statewalker-platform#338: like every application it is a configuration of fragments, its hosts
and its tests.

```sh
pnpm --filter "@statewalker/chat.app^..." run build   # the packages it uses, from the root
cd apps/chat
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm test
```

## Layout

```
application.ts          chatApp: its fragments, brand and setting defaults
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/ (EmbedPDF vendored); the application as devkit's hosts run it
scripts/run.ts          `browser`: its page opens on its layout; `serve [node|cellb|browser] [port]`: its
                        page for a person; `screenshots`: its views
tests/                  the application on the in-process host; tests/screenshots/ its views
```

Its page opens on its own views (`layout` in `application.ts`, statewalker-platform#340): the
explorer, the wiki and the chats.

## Its views

`node scripts/run.ts screenshots` takes them on the browser host at deviceScaleFactor 2:
[at start](tests/screenshots/1-start.png), [in use](tests/screenshots/2-in-use.png) (a wiki of
two files, a chat, the wiki's answer quoting and citing a section) and
[at phone width](tests/screenshots/3-phone.png). Every view is a surface of the runtime's view
objects, drawn from A2UI by the platform's page and the fragments' client halves. On a phone the
layout's first view, the Files, is in front (statewalker-platform#342). Two gaps are filed as
statewalker/statewalker-platform#347: the Wiki view's list of wikis goes stale, and re-opening an
open chat doesn't bring it to the front.

## What the tests show

- `tests/chat-app.test.ts`: the application is the files application's fragments but the
  editors, plus chat and wiki; a chat's agent, on the user's provider, is told about the wikis
  and searches them.
- `tests/chat.test.ts`: sessions created, kept apart and surviving a sleep; their tools the
  agent-exposed commands under the assistant's policy; renamed and deleted; the sessions view and
  a session's view; the chat's language sidecar; each member's own sessions.
- `tests/wiki.test.ts`: every top-level folder is a wiki, indexed when searched and following its
  files; search is an agent's and MCP's read, answering only what the caller may read; the wiki
  viewer asks, cites, saves and opens a source; the wiki's language sidecar.
- `tests/wiki-ask.test.ts`: an answer quotes the sections found without a provider, and is the
  model's with one, keeping only verified citations; answers and reports saved, frozen and kept
  across a sleep; ask is an agent's and MCP's read, saving is not.
- `tests/build.test.ts`: the build makes the Worker for each host and the page.

`node scripts/run.ts browser` (the CI job `chat (browser)`) opens its page on the browser host and
checks its layout. Its own fragments are also tested through their commands on test applications
of their own: `fragments/org.statewalker.chat` and `fragments/org.statewalker.wiki`, `tests/`.
