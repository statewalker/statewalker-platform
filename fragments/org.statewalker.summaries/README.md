# @statewalker/fragment.summaries

What each file, folder and collection of documents is about, in a few sentences written by the owner's fast model. With hundreds of documents an agent then knows what is there before it searches, and the search finds a document by its subject. It is off until an owner turns it on for a project, tells beforehand how much the model will read, and asks nothing twice for the same text.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.summaries/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `overview` | Overview | read | agent, mcp | `nothing-there` |
| `status` | Summaries: Status | admin |  |  |
| `turn-on` | Summaries: Turn On | admin |  | `no-project`, `no-model` |
| `turn-off` | Summaries: Turn Off | admin |  | `no-project` |
| `update` | Summaries: Go On | admin |  | `no-model` |
| `show-about` | What the Files Are About | read |  | `nothing-there` |
| `show` | Summaries | admin |  |  |

**View types**

`org.statewalker.summaries/summaries`, `org.statewalker.summaries/about`

**Menu items and keys**

- View: What the Files Are About (`show-about`)
- the settings dialog: Summaries (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.summaries/store` | workspace | any |  |
| `org.statewalker.summaries/visible` | workspace | any |  |
| `org.statewalker.build/step` | workspace | any |  |
| `system.files/file-fields` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `projects`, `choose`, `get`, `put`, `keep`, `forgetFailed`, `rev`, `bump`, `active`, `start`, `ended`, `stopped`, `visible`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `system.agents/model` (adapter), `org.statewalker.build/products` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- `overview` (`{ uri?, from?, limit?, size? }`) tells what a file, a folder or a collection is about, and lists what it holds, each thing with its own summary: folders first, then files. Without `uri` it lists the projects that have summaries. `state` says why there is no summary: `making`, `off` (none are made there) or `none` (too few files, or nothing to read). `size` shares so many characters among the entries; `from` goes on after those read before.
- Of a collection it tells `questions` too: up to three first questions that its documents answer.
- Each caller is told only of what they may read. The folders are made from the files the caller sees, and a summary belongs to exactly the files it was made from, so one that rests on a file hidden from the caller is not told, nor that there is one. An agent held to a collection is told of its documents alone.
- `turn-on` (`{ project, extensions?, exclude? }`) and `turn-off` are an owner's. The choice is kept by the fragment, not in the project's manifest: who may only write a project cannot spend the owner's tokens. Turning a project off drops its summaries. `status` tells, for each project, its files with text, how many have no summary yet, and the most tokens the model would read for those. `update` goes on after a stop, and asks again for the files the model gave no answer for.
- The search ([`org.statewalker.search`](../org.statewalker.search)) finds a file by its summary too. Such a result has `summary: true` and leads to the document; it is never one to cite, and the wiki's answers leave it out.
- Agents are told, where a project has summaries, to look at the overview first when they do not know what there is, and to cite the documents and never a summary.
- The Summaries view (`show`, an owner's) lists the projects with what each would cost, and turns them on and off. A collection's own page ([`org.statewalker.collections`](../org.statewalker.collections)) shows its summary and those of its documents.

## Requires

- `@statewalker/fragment.build` (`Products`, `Step`): the files' text, cut in pieces, whatever their type, and the chain that gives the summaries to the search.
- `@statewalker/system.agents` (`Model`, `Usage`, `/data`): the owner's fast model. What it uses is recorded for this fragment, and stops at the owner's monthly limit.
- `@statewalker/fragment.collections` (its commands): the collections and their documents, where the application has them.
- `@statewalker/fragment.assistant` (`AgentPlugin`), `@statewalker/system.files`, `@statewalker/system.jobs`, `@statewalker/system.l10n`, `@statewalker/system.workbench`; a host that runs Workflows.

## Use

```ts
await app.run(TurnOn, { project: "resource://notes", exclude: ["archive"] });
// once the job is done
await app.run(Overview, { uri: "resource://notes/house" });
// { uri: "resource://notes/house", state: "ready", summary: "Repairs and costs of the house…",
//   entries: [{ uri: "resource://notes/house/roof.md", path: "roof.md", kind: "file", summary: "…" }] }
await app.run(Search, { query: "roofing" });
// { results: [{ uri: "resource://notes/house/roof.md", summary: true, … }] }
```

An application includes it by listing `org.statewalker.summaries` in `Application.fragments`, with `org.statewalker.build` and `system.agents`, as `apps/research/application.ts` does.

## How the summaries are made

1. **Files.** The fast model reads a file's text and writes two to four sentences and up to ten words to look for it by. A text of at most 400 letters is its own summary, and no model is asked. A long text is read in up to six requests of 24,000 letters, then summed up from what they gave; of a longer one, pieces from all over it are read, and the overview says `partly`.
2. **Folders.** One that holds at least three files, and two things directly, is summed up from the summaries of what it holds, the inner folders first.
3. **Collections.** The same, from the summaries of its documents that lie in projects where summaries are on.

A summary is kept under a fingerprint of what it was made from. An unchanged file costs nothing, nor does one that was moved, copied or renamed; what is no longer used is dropped. A changed file is summed up again, with the folders and the collections around it.

The work is one job for the whole workspace, a few summaries in each step, so it goes on after a restart and can be followed and stopped. After a change it waits until the files have rested for two minutes. A text the model fails on three times, while it answers others, is left without a summary and told as such in the view. Cancelling the job stops it until a file changes again. It stops when the model answers nothing or the month's tokens are used up, the view says why, and it goes on with the next change, with `update`, or when the application wakes at least an hour later.

A summary is a model's own words. It can be wrong or miss what matters: it tells where to look, and no more.

## Test

- `tests/app.test.ts`, on its own test application with the search and a model that follows rules: nothing is asked before an owner turns it on; the overviews; what is asked again after a change, a copy and a removal; a file found by its summary and what turning off takes back; a file hidden from a reader; an agent held to some files; a model without an answer, one that refuses a text, one that fails, and a limit that is reached; two hundred files, whose own words are still found; a job stopped by hand; files that still change; the view.
- `tests/contract.test.ts`: the contract, the folders, and how long texts and large sets are read. `tests/l10n.test.ts`: every text in German, French and Russian.
- `apps/chat/tests/questions/run.ts summaries` measures, with a real model, what the summaries add to the search.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.sites`](../org.statewalker.sites), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.jobs`](../system.jobs), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/chat`](../../apps/chat), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/research`](../../apps/research).
<!-- layer:end -->
