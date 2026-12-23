---
title: Demos
description: "The platform's applications running in your tab."
agentSummary: "Where the platform's applications (`apps/`) will run in the reader's tab on CellB, as each demo is published. Live examples run today on Why, Architecture, Runs everywhere and Elements. Every application runs locally today with `node scripts/run.ts <host>`; the table lists what each one shows and which fragment guide page explains it."
---

Live examples run in your tab on [Why](/why/), [Architecture](/architecture/),
[Runs everywhere](/runs-everywhere/) and [Elements](/elements/).

The [applications](/modules/apps/) below run on your machine. Build an application's packages once
(`pnpm --filter "@statewalker/<app>.app^..." run build`), then run `node scripts/run.ts node`
from its folder (or `workerd`, `cellb`, `bun`, `browser`; `serve` opens its page on
`127.0.0.1:8080`). The [fragment guide](/guide/09-testing-and-demos/#the-demos) lists the
checked commands.

| Application | What it shows | Explained in |
| --- | --- | --- |
| [template](/modules/apps/template/) | hello: a command, a view, a job, a setting | [Architecture](/guide/01-architecture/), [Commands](/guide/04-commands/) |
| [notes](/modules/apps/notes/) | the explorer, Markdown with its preview, PDFs, quick notes | [Adapters](/guide/03-adapters/), [Views and A2UI](/guide/05-views-and-a2ui/) |
| [processes](/modules/apps/processes/) | a state-machine process per keyed instance | [Server part](/guide/02-server-part/) |
| [files](/modules/apps/files/) | a file manager over every storage and its editors | [Adapters](/guide/03-adapters/) |
| [code-studio](/modules/apps/code-studio/) | a TypeScript project edited, built, previewed, kept in git | [Loading and catalogs](/guide/08-loading-and-catalogs/) |
| [assistant](/modules/apps/assistant/) | an agent under the user's Allow/Ask/Block policy | [Commands](/guide/04-commands/), [Runtime and server RPC](/guide/07-runtime-and-server-rpc/) |
| [chat](/modules/apps/chat/) | an agent answering from your files, with citations | [Client components](/guide/06-client-components/) |
