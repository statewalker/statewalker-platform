# apps

**[platform-model](platform-model)** is the platform model's application: its catalog (`apps/`), its host entries and the backends they enable (`src/hosts/`), its page entry (`web/main.tsx`, `startPage` from `@statewalker/core.workbench.view-shadcn`), its runner and scenario (`scripts/`), built by `@statewalker/devkit.app-shell.node`. The old line's applications were moved onto it by statewalker/statewalker-root#763: files (`filesApp`, #827), notes (`notesApp`, #831), assistant (`assistantApp`, #847) and sandbox (`sandboxApp`, #848); none is left.

**[template](template)** is the smallest application on the platform, laid out as platform-model is: an application definition, a catalog, host entries, a page and one fragment of its own (`org.statewalker.hello`). Copy it to start an application.

- files: replaced by [platform-model](platform-model)'s `filesApp`, which carries the old app's data in a browser into it on its first start at the old app's origin (`node scripts/run.ts serve browser 4173`; statewalker/statewalker-root#827).
- sandbox: replaced by platform-model's `sandboxApp` and the fragment [`org.statewalker.sandbox`](../fragments/org.statewalker.sandbox): untrusted code in an iframe on a random origin, in a CellB runtime of its own, reaching the system only through a broker under the page's token narrowed to a grant (one folder, selected commands, proxied network) that is shown on the page and empty by default (statewalker/statewalker-root#848).

- [platform-model](platform-model): the platform's application, begun as a prototype (statewalker-root ADR `2026-12-14-prototype-is-the-platform`): one model of tokens, a registry and adaptable handles, fragments assembled into app runtimes as Durable Objects, storages per host, the UI sent as A2UI, one edge with Biscuit tokens, MCP and HTTPeers, on Node, workerd, CellB and CellB in Chromium. It keeps its own Biome configuration (the root lint skips it) and does not use the app shell; its modules move to `packages/` and `fragments/` one at a time.

The demos are specified in statewalker/statewalker-root#215. Each README's "What the tests show" maps its test steps to the features they show, and its "Acceptance" section maps the spec's criterion for that demo to the tests that cover it and links what is not covered yet.
