# apps

Every application is a predefined configuration of fragments, in a folder of its own
(statewalker-platform#338, decided on statewalker/statewalker-root#706 Q4). Fragments are added and
removed while an application runs, and they all share the workbench's menus, dock panels, dialogs,
notifications and settings. A folder holds only:

- the application's definition: `application.ts` (its fragments, brand, setting defaults and initial layout, statewalker-platform#340) and
  `catalog.ts` (what its hosts can run: the application, its fragments and those it offers to add,
  their language sidecars);
- its hosts: `src/hosts/entry-*.ts` (the Worker for workerd and Cloudflare, CellB on Node, CellB in
  a tab), `src/hosts/backends.ts` when it enables storage backends of its own, `wrangler.jsonc`;
- its page: `web/` (`index.html`, `main.tsx` calling `startPage` from
  `@statewalker/core.workbench.view-shadcn`, `styles.css` importing that package's styles, and
  `cellb-host.ts`);
- its scripts: `scripts/build.ts` (on `@statewalker/devkit.app-shell.node`'s `appBuilder`) and
  `scripts/run.ts` (on `@statewalker/devkit.app-shell.node/hosts`: `node scripts/run.ts <host>`
  runs its part of the cross-host scenario on node, workerd, cloudflare, cellb, bun or browser, and
  `serve` its page for a person), with its part of the scenario beside them;
- its tests (`tests/`) and its views' screenshots (`tests/screenshots/`, `node scripts/run.ts
  screenshots`), and its part of the cross-host scenario, one CI job per host it supports
  (the `apps` matrix of `.github/workflows/ci.yml`).

Code that belongs in a fragment or a package lives there; the repository's `tests/apps.test.ts`
checks every folder.

| Application | What it is | Its part of the scenario |
|---|---|---|
| [files](files) | the old `apps/files`: the explorer over every storage (S3 among them), the editors, the workbench; most of the platform's end-to-end tests run on it | the S3 step on every host; the page by clicks, phones and the old app's data in the browser |
| [notes](notes) | the old `apps/notes`: the files, Markdown and PDF, quick notes; formerly apps/platform-model, the platform's code base begun as a prototype | the platform's model on notes runtimes on every host; attach in two tabs |
| [chat](chat) | sandclaw's chat-mini and wiki-viewer (#313) | its layout in the browser |
| [assistant](assistant) | the old `apps/assistant`: todos, a tally, agent sessions, the model proxy (statewalker-root#847) | its layout in the browser, on a desk and a phone |
| [sandbox](sandbox) | the old `apps/sandbox`: a script in a random-origin iframe behind a broker (statewalker-root#848) | the iframe and the broker in Chromium |
| [file-sync](file-sync) | peers share folders and keep them in sync by git over HTTPeers (statewalker-root#861) | two peers' pages on Node hosts on one mesh, in Chromium; its layout in the browser |
| [code-studio](code-studio) | the code studio, cellb.dev's sandbox rebuilt (statewalker-root#860): the explorer and the TypeScript editor, the builders and the preview, chats, git with checkpoints, search, HTTPeers | a web app opened, edited, built, previewed, committed and pushed, and edited by an agent after a checkpoint, on Node and in the browser |
| [peershare](peershare) | sandclaw's PeerShare (#326) | two members, a relay and a Service in a session origin, in Chromium |
| [processes](processes) | statewalker-fsm's process explorer and debugger, and fsm.process's examples (statewalker-root#792) | the explorer's and debugger's tests on every host; the page by clicks |
| [template](template) | the smallest application, to copy | greet, its count across a sleep and its view on every host |

The demos are specified in statewalker/statewalker-root#215. Each README's "What the tests show"
maps its test steps to the features they show.
