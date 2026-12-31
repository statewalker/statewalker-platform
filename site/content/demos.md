---
title: Demos
description: "Live examples that run in your tab, and the platform's ten applications to run on your machine."
agentSummary: "Live examples run in the reader's tab on Why (add and remove a fragment), Elements (run commands, two panes on one view), Architecture (sleep and wake) and Runs everywhere (the scenario, and the same answers as workerd). The ten applications in `apps/` run locally: `node scripts/run.ts serve` opens the page, `node scripts/run.ts browser` runs the checks in a headless Chromium for every application; template, notes, files and processes also take node, workerd, cloudflare, cellb and bun; code-studio and file-sync also take node."
---

## In your tab

Nothing to install. Each example runs the platform's own code in this browser tab, and nothing
leaves it.

- [Add a feature while it runs](/why/#add-a-feature-while-it-runs): add a tally or a to-do list to a
  running application, use it, remove it.
- [Run a command as a person or as an agent](/elements/#commands): the same command, and what an
  agent may not do.
- [One view in two panes](/elements/#views-and-a2ui): type in one, press Greet in the other.
- [Put every object to sleep](/architecture/#three-kinds-of-object): the count comes back from storage.
- [The same answers as a server](/runs-everywhere/#the-same-answers-on-workerd-and-in-this-tab):
  eight requests, compared with a run on workerd.

## On your machine

From a clone of the
[repository](https://github.com/statewalker/statewalker-platform), build an application's packages
once, then open its page:

```sh
pnpm install
pnpm --filter "@statewalker/template.app^..." run build
cd apps/template && node scripts/run.ts serve   # then open http://127.0.0.1:8080/
```

`node scripts/run.ts browser` runs an application's checks in a headless Chromium. It works for
every application. The template, notes, files and processes also take `node`, `workerd`,
`cloudflare`, `cellb` and `bun`; code-studio and file-sync also take `node`.

| Application | What it shows | Explained in |
| --- | --- | --- |
| [template](/modules/apps/template/) | hello: a command, a view, a job, a setting | [Architecture](/guide/01-architecture/), [Commands](/guide/04-commands/) |
| [notes](/modules/apps/notes/) | the explorer, Markdown with its preview, PDFs, quick notes | [Adapters](/guide/03-adapters/), [Views and A2UI](/guide/05-views-and-a2ui/) |
| [files](/modules/apps/files/) | a file manager over every storage, and its editors | [Adapters](/guide/03-adapters/) |
| [processes](/modules/apps/processes/) | a state-machine process per keyed instance | [Server part](/guide/02-server-part/) |
| [code-studio](/modules/apps/code-studio/) | a TypeScript project edited, built, previewed, kept in git | [Loading and catalogs](/guide/08-loading-and-catalogs/) |
| [assistant](/modules/apps/assistant/) | an agent under the user's Allow/Review/Ask/Block policy | [Commands](/guide/04-commands/), [Runtime and server RPC](/guide/07-runtime-and-server-rpc/) |
| [chat](/modules/apps/chat/) | an agent answering from your files, with citations | [Client components](/guide/06-client-components/) |
| [file-sync](/modules/apps/file-sync/) | a folder shared with another peer, both copies kept the same | [Server part](/guide/02-server-part/) |
| [sandbox](/modules/apps/sandbox/) | an untrusted script in an iframe, reaching only what you grant | [Commands](/guide/04-commands/) |
| [peershare](/modules/apps/peershare/) | local HTTP services shared with the people you invite | [Runs everywhere](/runs-everywhere/) |

Next: [build a fragment](/build-a-fragment/).
