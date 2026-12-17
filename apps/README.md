# apps

**[platform-model](platform-model)** is the platform model's application: its catalog (`apps/`), its host entries and the backends they enable (`src/hosts/`), its page entry (`web/main.tsx`, `startPage` from `@statewalker/core.workbench.view-shadcn`), its runner and scenario (`scripts/`), built by `@statewalker/devkit.app-shell.node`. The other applications below are the old line's, moved onto the model by statewalker/statewalker-root#763.

**[template](template)** is the smallest application on the platform, laid out as platform-model is: an application definition, a catalog, host entries, a page and one fragment of its own (`org.statewalker.hello`). Copy it to start an application.

The old line's demo applications (`assistant`, `sandbox`), each with its own fragments. They are private and never published.

An app holds only its application definition (`application.json`: id, brand, baseline, layout), its platform version (`platform.json`), its own code (`src/main.tsx`, which renders it), its fragments and its tests. The build, the launch configurations (`browser`, `node`, `wrangler`), the boot of the kernel with the core fragments and the baseline, CellB's ServiceWorker and shard worker and the server secrets are shared: [`@statewalker/app-shell.node`](../packages/app-shell.node) (`app-shell build`, `app-shell launch <configuration>`) and [`@statewalker/app-shell.browser`](../packages/app-shell.browser) (`startApp`, `boot`).

- [assistant](assistant): agents. Sessions on a fake model whose tools are only agent-exposed commands, under the user's Allow/Ask/Block policy, approvals and `ask-user` questions from any view, a server half's own surface, agent plugins carried by fragments, and a provider key in the vault used only by the model proxy.
- files: replaced by [platform-model](platform-model)'s `filesApp`, which carries the old app's data in a browser into it on its first start at the old app's origin (`node scripts/run.ts serve browser 4173`; statewalker/statewalker-root#827).
- [sandbox](sandbox): untrusted code in an iframe on a random origin, in a CellB runtime of its own, reaching the system only through a broker whose grant (one folder, selected commands, proxied network) is shown on the page and empty by default; the sandbox can neither install a fragment nor read a secret.

- [platform-model](platform-model): the platform's application, begun as a prototype (statewalker-root ADR `2026-12-14-prototype-is-the-platform`): one model of tokens, a registry and adaptable handles, fragments assembled into app runtimes as Durable Objects, storages per host, the UI sent as A2UI, one edge with Biscuit tokens, MCP and HTTPeers, on Node, workerd, CellB and CellB in Chromium. It keeps its own Biome configuration (the root lint skips it) and does not use the app shell; its modules move to `packages/` and `fragments/` one at a time.

The demos are specified in statewalker/statewalker-root#215. Each README's "What the tests show" maps its test steps to the features they show, and its "Acceptance" section maps the spec's criterion for that demo to the tests that cover it and links what is not covered yet.
