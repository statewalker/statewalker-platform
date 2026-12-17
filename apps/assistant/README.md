# Assistant

statewalker-platform's old `apps/assistant` rebuilt as fragments on the platform
(statewalker/statewalker-root#847, part of #763): the workbench and its language, a todo list
([`org.statewalker.todos`](../../fragments/org.statewalker.todos)), a tally
([`org.statewalker.tally`](../../fragments/org.statewalker.tally)), agent sessions under the
user's Allow/Ask/Block policy ([`org.statewalker.assistant`](../../fragments/org.statewalker.assistant)),
the model provider behind them ([`org.statewalker.model-proxy`](../../fragments/org.statewalker.model-proxy))
and an agent plugin ([`org.statewalker.planner`](../../fragments/org.statewalker.planner)).
Moved out of `apps/platform-model` into a folder of its own by statewalker-platform#338: like every
application it is a configuration of fragments, its hosts and its tests.

```sh
pnpm --filter "@statewalker/assistant.app^..." run build   # the packages it uses, from the root
cd apps/assistant
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm test
```

## Layout

```
application.ts          assistantApp: its fragments, brand and setting defaults
catalog.ts              what its hosts can run: the application, its fragments, their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx, styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/; the application as devkit's hosts run it
scripts/run.ts          `serve [node|cellb|browser] [port]`: its page for a person
tests/                  the application on the in-process host
```

## What the tests show

- `tests/assistant.test.ts`: todos added, listed, cleared and kept across a sleep, agents listing
  and adding them but never clearing (A1); the tally counted in its server half (A2); a session's
  tools are the commands exposed to agents, reads run while writes ask the user, and a blocked
  level never asks (A3); an agent's question through ask-user (A4); what the open views show (A7);
  the planner's instructions and skill in every session (A6); another fragment's turn on its own
  session (A8); each member's own session, approvals and questions reaching only that member
  (#324, #328).
- `tests/model-proxy.test.ts`: sessions stay on the fake model without a key and an endpoint;
  with both, each step goes to the provider with the key from the vault, which no event carries;
  an editor can neither redirect the owner's key nor loosen the owner's policy (gate of #302).
- `tests/build.test.ts`: the build makes the Worker for each host and the page.

The application has no part in the cross-host scenario yet: its CI is the `ci` job's tests.
