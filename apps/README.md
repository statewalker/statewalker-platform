# apps

Every application is a predefined configuration of fragments, in a folder of its own. Fragments
are added and removed while an application runs, and they all share the workbench's menus, dock
panels, dialogs, notifications and settings. A folder holds only:

- the application's definition: `application.ts` (its fragments, brand, setting defaults and
  initial layout) and `catalog.ts` (what its hosts can run: the application, its fragments and
  those it offers to add, their language sidecars);
- its hosts: `src/hosts/entry-*.ts` (the Worker for workerd and Cloudflare, CellB on Node, CellB in
  a tab), `src/hosts/backends.ts` when it enables storage backends of its own,
  `src/hosts/<fragment id>.ts` when a fragment's server part needs something of its host,
  `wrangler.jsonc`;
- its page: `web/` (`index.html`, `main.tsx` calling `startPage` from
  `@statewalker/core.shell.browser`, `styles.css` importing that package's styles, and
  `cellb-host.ts`);
- its scripts: `scripts/build.ts` (on `@statewalker/devkit.app.node`'s `appBuilder`) and
  `scripts/run.ts` (on `@statewalker/devkit.app.node/hosts`: `node scripts/run.ts <host>`
  runs its part of the cross-host scenario on node, workerd, cloudflare, cellb, bun or browser, and
  `serve` its page for a person), with its part of the scenario beside them;
- its tests (`tests/`) and its views' screenshots (`tests/screenshots/`, `node scripts/run.ts
  screenshots`), and its part of the cross-host scenario, one CI job per host it supports
  (the `apps` matrix of `.github/workflows/ci.yml`);
- its `README.md`, which follows the module template, [docs/module-readme.md](../docs/module-readme.md):
  what the application is for, then Provides, Requires, Use, Test and Layer. `pnpm run docs`
  writes its fragments, initial layout, setting defaults, hosts and layer from the code.

Code that belongs in a fragment or a package lives there; the repository's `tests/apps.test.ts`
checks every folder.

| Application | What it is | Its part of the scenario |
|---|---|---|
| [files](files) | the explorer over every storage (S3 among them), the editors, the workbench; most of the platform's end-to-end tests run on it | the S3 step on every host; the page by clicks, phones and the old app's data in the browser |
| [notes](notes) | the files, Markdown and PDF, quick notes | the platform's model on notes runtimes on every host; attach in two tabs |
| [chat](chat) | agent chats over the files, and wikis the agent searches | its layout in the browser |
| [research](research) | the documents of a subject in one collection, chats held to it, and pages made from it whose every statement cites a document | a collection, a table made from it, a changed source and a chat, in the browser |
| [kitchen-sink](kitchen-sink) | every fragment of the platform but the examples, with sample files of every kind | documents, versions, a project, a script, a synchronized folder and the search together, on CellB and in the browser |
| [assistant](assistant) | todos, a tally, agent sessions under the user's policy on statewalker-ai's agents | its layout in the browser, on a desk and a phone |
| [sandbox](sandbox) | a script in a random-origin iframe behind a broker | the iframe and the broker in Chromium |
| [file-sync](file-sync) | peers share folders and keep them in sync by git over HTTPeers | two peers' pages on Node hosts on one mesh, in Chromium; two tabs on one mesh in the browser |
| [code-studio](code-studio) | the explorer and the TypeScript editor, the builders and the preview, chats, git with checkpoints, search, HTTPeers | a web app opened, edited, built, previewed, committed and pushed, and edited by an agent after a checkpoint, on Node and in the browser |
| [peershare](peershare) | local HTTP services shared with invited Guests over HTTPeers | two members, a relay and a Service in a session origin, in Chromium |
| [processes](processes) | the process explorer and debugger, and fsm.process's examples | the explorer's and debugger's tests on every host; the page by clicks |
| [template](template) | the smallest application, to copy | greet, its count across a sleep and its view on every host |

Each README's Test section maps its test steps to the features they show.
