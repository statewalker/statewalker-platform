---
description: "Every part of a StateWalker fragment and how the parts talk, from the whole picture down to each interface: server part, adapters, commands, views over A2UI, client components, RPC between the runtime half and the server part, loading and catalogs, tests and demos."
---

# The fragment guide

A fragment is the platform's unit of extension: one package with a contract (`api.ts`), a
runtime half that runs in the app runtime (`index.ts`), a server part that keeps its data in a
Durable Object (`server.ts`), and, only when it needs one, a client half for the page
(`client.ts`). This guide describes every one of those parts, their interfaces and how they talk,
from the whole picture down to the detail of each call. Each page has diagrams drawn in the same
lanes, code copied from real fragments, and a demo you can run.

Read the [legend](legend.md) first: it fixes the colours, glyphs, arrows, lanes and names every
diagram and page uses.

![Level 0: clients reach the edge, then the app runtime, whose view hub, commands and adapters sit over its registry; adapters call their fragment's server part over RPC as the caller; the server part keeps its storage, reaches its keyed instances and starts Workflows; code loads from the archive store](../diagrams/guide/l0-overview.svg)

## The pages

Each page says what one part is for, shows a diagram, explains it with code from real fragments,
and ends with a demo to run and a reference table. Read them in order the first time; after that,
the reference table at the end of each is the quickest way back in.

| Page | After it you can |
| --- | --- |
| [Architecture overview](01-architecture.md) | say what runs where, who may call whom, and follow one click to the storage and back |
| [The server part](02-server-part.md) | keep a fragment's data, set an alarm, split data over instances, start long work |
| [Adapters](03-adapters.md) | give commands, views and other fragments typed access to that data |
| [Commands](04-commands.md) | declare an action once for people, agents, MCP and programs, with checked input and errors |
| [Views and A2UI](05-views-and-a2ui.md) | describe a view as data, and keep it up to date on every connected page |
| [Client components](06-client-components.md) | add React components where the basic ones are not enough |
| [Runtime and server over RPC](07-runtime-and-server-rpc.md) | choose who a call acts as, and know what may cross between a fragment's two halves |
| [Loading and catalogs](08-loading-and-catalogs.md) | pair a fragment's halves, offer it in a catalog, install and remove it while the application runs |
| [Testing and demos](09-testing-and-demos.md) | test a fragment through its commands and run it on every host |
| [For AI agents](10-for-agents.md) | hand the work to an agent: the rules, the file templates and a checklist |
| [Look and brand](11-look-and-brand.md) | give an application a customer's brand, a style and a page layout, and write views that follow them |
| [One application](12-one-application.md) | write a fragment that behaves as its neighbours do: the seven rules and their checks |

In a hurry? [Build a fragment](../../site/content/build-a-fragment.md) goes from an empty folder to
a running fragment. [Loading fragments at run time](../reference/run-time-loading.md) and the other
pages of the [package reference](../reference/README.md) hold the rules and the limits.

A section marked **Status: today** describes what the code does. **Status: planned** marks what is
decided and not built yet.
