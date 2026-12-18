# apps

**[platform-model](platform-model)** is the platform model's application: its catalog (`apps/`), its host entries and the backends they enable (`src/hosts/`), its page entry (`web/main.tsx`, `startPage` from `@statewalker/core.workbench.view-shadcn`), its runner and scenario (`scripts/`), built by `@statewalker/devkit.app-shell.node`. The old line's applications were moved onto it by statewalker/statewalker-root#763: files (#827), notes (`notesApp`, #831), assistant (#847) and sandbox (#848); none is left. The products follow (statewalker/statewalker-root#762 step 6).

Each application is moving into a folder of its own (statewalker-platform#338), holding its definition, its run and deploy scripts and its own end-to-end tests:

- **[files](files)**: the files, the explorer and the viewers (Markdown, Rich Text, images, PDF, JavaScript), S3 storages, and the old apps/files' data carried over in a browser (statewalker/statewalker-root#827).
- **[assistant](assistant)**: the assistant's chat with its tools, the todos and the tally (statewalker/statewalker-root#847).
- **[chat](chat)**: sandclaw's chat-mini and wiki-viewer, the files, the explorer and the viewers with the fragments [`org.statewalker.chat`](../fragments/org.statewalker.chat) and [`org.statewalker.wiki`](../fragments/org.statewalker.wiki) (statewalker-platform#313).
- **[peershare](peershare)**: sandclaw's PeerShare, the files and the explorer with the fragment [`org.statewalker.peershare`](../fragments/org.statewalker.peershare) (statewalker-platform#326).
- **[processes](processes)**: statewalker-fsm's process explorer and debugger as one application, and fsm.process's examples, with the workbench and [`org.statewalker.fsm-process`](../fragments/org.statewalker.fsm-process) (statewalker/statewalker-root#792).
- **[sandbox](sandbox)**: untrusted code in an iframe on a random origin, reaching the system only through a broker under a grant, with the fragment [`org.statewalker.sandbox`](../fragments/org.statewalker.sandbox) (statewalker/statewalker-root#848).

**[template](template)** is the smallest application on the platform, laid out as platform-model is: an application definition, a catalog, host entries, a page and one fragment of its own (`org.statewalker.hello`). Copy it to start an application.

- files: replaced by [files](files), which carries the old app's data in a browser into it on its first start at the old app's origin (`node scripts/run.ts serve browser 4173`; statewalker/statewalker-root#827).
- sandbox: replaced by [sandbox](sandbox) and the fragment [`org.statewalker.sandbox`](../fragments/org.statewalker.sandbox): untrusted code in an iframe on a random origin, in a CellB runtime of its own, reaching the system only through a broker under the page's token narrowed to a grant (one folder, selected commands, proxied network) that is shown on the page and empty by default (statewalker/statewalker-root#848).

- [platform-model](platform-model): the platform's application, begun as a prototype (statewalker-root ADR `2026-12-14-prototype-is-the-platform`): one model of tokens, a registry and adaptable handles, fragments assembled into app runtimes as Durable Objects, storages per host, the UI sent as A2UI, one edge with Biscuit tokens, MCP and HTTPeers, on Node, workerd, CellB and CellB in Chromium. It keeps its own Biome configuration (the root lint skips it) and does not use the app shell; its modules move to `packages/` and `fragments/` one at a time.

The demos are specified in statewalker/statewalker-root#215. Each README's "What the tests show" maps its test steps to the features they show, and its "Acceptance" section maps the spec's criterion for that demo to the tests that cover it and links what is not covered yet.
