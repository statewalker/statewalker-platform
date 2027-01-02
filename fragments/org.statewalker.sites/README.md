# @statewalker/fragment.sites

Sites the assistant writes from your files: you choose the files and a tree of topics, and it writes a folder of Markdown pages where every statement links the exact words it rests on. Nothing is kept that the files do not say: each statement is verified before its page is saved, and a report lists what was rewritten, removed or found to disagree. Another measures how much of the files the site uses.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.sites/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `new` | Write a Site from Files… | write | agent, mcp | `no-folder`, `no-files`, `not-a-name`, `exists`, `read-only`, `no-model`, `unanswered` |
| `write` | Write the Site | write | agent, mcp | `no-site`, `read-only`, `no-model`, `busy` |
| `rewrite` | Rewrite with a Remark… | write |  | `no-site`, `read-only`, `no-model`, `busy` |
| `measure` | Measure What It Uses of Its Files… | write |  | `no-site`, `read-only`, `no-model`, `busy` |
| `add-facts` | Add the Facts Left Out | write |  | `no-site`, `read-only`, `no-model`, `busy`, `nothing-left` |
| `check` | Check the Health of a Site | write | agent, mcp | `no-site`, `read-only`, `no-model`, `busy` |
| `decide` | Decide on the Proposals for a Site | write | agent, mcp | `no-site`, `read-only`, `none`, `gone`, `many` |
| `build` | Build as a Notebook Site | write | agent, mcp | `no-site`, `read-only`, `in-project`, `busy`, `no-builder`, `bad-manifest` |
| `list` | List Sites | read | agent, mcp |  |
| `show` | Sites | read |  |  |
| `status` | Site Status | read | agent, mcp | `no-site` |
| `edit` | Edit the Contents of a Site | write | agent, mcp | `no-site`, `read-only`, `changed`, `title`, `edge`, `section`, `many`, `sources`, `nobody-to-ask` |
| `add-page` | Add a Page to a Site | write | agent, mcp | `no-site`, `no-sites`, `read-only`, `title`, `many`, `no-sources`, `no-source`, `not-a-source`, `not-held`, `not-for-all` |
| `contents` | Contents of a Site | read |  | `no-site` |
| `read` | Read as a Website | read |  | `no-site` |

**View types**

`org.statewalker.sites/sites`, `org.statewalker.sites/contents-editor`, `org.statewalker.sites/website`

**Menu items and keys**

- View: Sites (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.sites/jobs` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `system.files/file-status` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.sites/notify` | `"toast"` | A site is brought up to date, or out of date (choice, group `notifications`) |
| `org.statewalker.sites/quiet` | `"5"` | After its files change, a site is brought up to date once they rest for (choice, group `org.statewalker.sites`) |
| `org.statewalker.sites/limit` | `"20"` | Pages written at most when files change (choice, group `org.statewalker.sites`) |

**Halves**

- Server part (its fragment instance): `start`, `active`, `ended`, `known`, `forget`.
- Client half (`../client/client.tsx`): the components `SiteTopics`, `SiteSources`, `SiteReader`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `system.agents/model` (adapter), `org.statewalker.build/products` (adapter), `system.files/project` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- **A site** is a folder of the project. Its `contents.md` says all there is to choose:

  ```md
  ---
  sources:
    - clients/dupont/**
    - "!**/drafts/**"
  when-files-change: rewrite
  ---
  # Dupont renovation

  - [Budget](budget.md): what was agreed, and what was spent
    - Agreed amounts: from the signed contracts only
  - [Planning](planning.md)
  ```

  `sources` are paths and masks in the project (`*`, `?`, `**`; `!` first leaves files out; a folder's name takes, or leaves out, all it holds). A topic with a link is a page, one without is a section of the page above it, and what follows the title tells the model what should go in it. `when-files-change: mark` only marks the pages that are out of date. A line that cannot be followed is told on the contents page's row in the explorer.
- **Its sources** are read through the build fragment's `Products`, so whatever a fragment can read as a document (Markdown, text, Word, Excel, PowerPoint, OpenDocument, PDF) can be a source. A site's own folder and other sites' never are. Neither is a file that fewer people may read than the site: the site would show it to them. A file hidden from a reader later goes from the pages and the report the next time the site is written; a change of the access rules alone starts nothing, so write the site again after one. At most 1,000 files and 20 million characters are read. An agent to which some files of the project are closed (a chat about chosen documents, a restricted folder) makes, writes and checks no site of it.
- **Its pages** are Markdown files anyone can read, move and version. A number after a statement links the file and shows the words. Names of code between backquotes are shown as code (what could be HTML, a link or an expression is shown as text, without the backquotes), and the words of a Markdown file without the marks of its bold words, links and headings. What a person writes on a page stays whenever the page is written again: paragraphs under their heading, headings of their own, the page's properties, and what comes after the list of sources. Text the model wrote and a person changed counts as theirs. A file of a page's name that stood there before is left as it is, until Write This Page Again is asked for it. Paragraphs the files do not support are listed in the report.
- `new` asks for a name and the sources, proposes the contents from the files' headings, writes `contents.md`, opens it and asks whether to write the pages. With `name`, it asks nothing. `write` writes every page that is not current, or the one `uri` names (`page`), with a `remark`. `rewrite` asks for the remark. `status` says where each page stands. Writing needs write access to the site's folder, and is a job of its caller: they follow and stop it as any other.
- `measure` asks whether to, naming the files and about how many requests it takes, then reads the site's files to the end and writes `coverage-report.md` in its folder:
  - **Precision**: of what the site's pages say, a person's paragraphs too, the share its files support, judged again.
  - **Recall**: of the facts in the files about the site's topics, the share the site says. A fact of no topic is not counted; it is listed by subject, for whoever wants a topic for it.
  - **F1**: their harmonic mean.

  Each fact left out is listed with its file and exact words. One ticked there is not needed, and no longer counted. `add-facts` writes the pages of the others again with them, 100 for a topic at once and 240 in all; a page a person wrote is left as it is. What changed after a measurement is told as not measured until the next one, which reads only what changed. At most 2 million characters are read; the files after them are listed as unread.
- **It is kept.** What the site could have and lacks is proposed in `_health.md` of its folder, and nothing of it is done before a person, or their agent, decides:
  - *New topics.* When a file came since the last writing and no topic took a fact of it, the model is asked whether it belongs to a topic there is, asks for a new one, or is worth none. Files on one subject make one proposal. The members are told of it as of a site brought up to date.
  - *Links.* Two pages whose sentences speak of the same things, and of which neither leads to the other. Accepted, each gets a line "See also: …" before its sources, at once and with no request to the model, also on a page a person changed.
  - *Statements a newer file contradicts.* A statement is compared with the passages nearest to it in files that changed after all those it rests on. The proposal holds what is true now with the exact words of the newer file, checked as a statement of a page is. Accepted, the page rests on them in place of the old ones, and is written again.

  `check` (Check Its Health) looks for all three, at most 200 files, 64 pairs of pages and 200 statements at a time, in requests of eight; what was looked at is not asked again until it changes. The report also lists the topics with no page yet, and the pages no other page leads to. `decide` settles proposals: by their ids, as `status` lists them, or, without any, those ticked in the report once the person agrees in a dialog. Those refused are not proposed again. A file's time is that of its storage: after a git checkout, say, all may have the same, and then none is newer.
- **Its log** (`_log.md`) has a line for each writing, page kept, check and decision: when, by whom (a member, an agent for them, or the site itself), the files read for the first time and the pages written. The site only adds to it, with one exception: the name of a file that is gone, or that a reader may no longer see, is taken out.
  A file a person named `_health.md` or `_log.md` is left as it is, and the site then writes none.
- **On a schedule**: a script of a project of scripts (`org.statewalker.scripts`) runs the check, once its project was granted the command `org.statewalker.sites/check`. The requests count in the owner's monthly limit as any other.

  ```ts
  export default (_: unknown, { call }) =>
    call("org.statewalker.sites/check", { uri: "resource://notes/About" });
  ```

- **The Sites view** (View > Sites, `show`) lists the sites the member may read, each with its most urgent state (being written or measured, pages that failed, lines of its contents to check, pages to write, up to date) and one button for it: Stop, Try Again, Write or Report. A click on a title opens its contents view. New Site… asks as `new` does, first for the project when there are several (by its name when there are more than eight). A viewer's rows have no buttons. `list` answers the same to an agent. A site is found at the top of a project, where it was written, or anywhere the chain has read.
- **The contents view** (`contents`) edits `contents.md` without its text: the topics as a tree with where each page stands, the masks with how many files each takes or leaves out, and what happens when those files change. The menu of a topic renames and describes it, adds a page or a section, moves it up, down, under the one above or out, and removes it once the person agrees; its keys are Alt and the arrows, F2 and Delete. Removing a topic leaves its written page in the folder. Open as Text shows the file itself, and both follow each other. A change never starts writing. A viewer sees the tree without menus. While it is worked in, all of this is in the menus too, for the topic selected, and the Outline lists the topics and selects one.
- **As a website** (`read`, on the site's folder and its contents page, and from the contents view once a page is written) the written pages are shown with a menu, on an address of their own, in a view or in a window of its own. The page of the application serves that address, reading each page as its member: it answers while the application is open, for that member only, and shows no more than their files do. The number after a statement goes to its exact words in the page's list of sources, and a file's name there opens it in the application. The pages carry no script and may run none. It needs PeerShare's session origins (`ps-<name>.localhost` on the loopback; a deployment names its own with `<meta name="peershare-session-origin">`): without one, the view says so. The Outline lists its pages, marks the one shown and turns to another.
- **As notebooks** (`build`, Build as a Notebook Site on the site's folder, where the application has `org.statewalker.build-notebooks`) the site's folder becomes a project of its own: built with a menu in the order of its contents and a search, seen in the preview, deployed and exported as any project of notebooks. It is still written from the files of the project around it, and built again as its pages change. A number goes to its words in the page's list of sources; the files themselves, `contents.md`, the reports and pages no longer in the contents are not in what is built. `${…}` in a file's words stays text. A notebook a person adds beside the pages is in the menu after them, once the site is next written or built by this command. What they set of the builder in `.project/manifest.json` stays, but for its `title` and `pages`.
- **A page given** (`add-page`): a text someone has already, an answer say, is kept as a page, with its sources given as data: for each, the file, and its exact words. The text names them by number (`[1]`). Code checks that each file holds its words, and that all who read the site may read it, before anything is written; a page of a site may be cited like any file. Of the text's Markdown, paragraphs, lists, headings, bold words and names of code stay; a link, HTML or a cell of code is shown as text. The contents page lists it. It is then a person's page: a writing of the site leaves it, and Write This Page Again writes it from the site's files, without the text it was added with. Without `uri`, the person picks the site, and the title. The check alone is `checkQuotes`, of the package's `./quotes` entry, for any other place people read.
- **Charts** (in a site built as notebooks). When a page is written, the model may name up to three charts of the CSV, TSV and JSON files among its sources: the table, its columns, the kind (`bar`, `line`, `area`, `dot`) and a title. Code checks them against the table and writes the cell, with a link to the file under it; a column that is not there, or holds no numbers, drops the chart and is told in the report, and a title that claims more than the table gives way to the names of its columns. The cell reads a copy in the site's `data` folder, of the columns its charts draw alone, so nothing else of the file is published, and a column goes from it once no chart draws it. Where a person's own code on a page reads the copy, it keeps every column its charts ever drew. The copy follows the file, and goes when a reader of the site may no longer read the file. A chart a person changed is theirs, and stays. A page written before its site was built as notebooks gets its charts the next time the site is written.
- `edit` makes one such change (`do`: `title`, `describe`, `add`, `remove`, `move`, `sources` or `when`) and leaves every other line of the file as it is; an agent names the topic by the `at` that `status` gives it. A topic whose line changed since is refused rather than guessed.
- **A wiki of code**: where the sources are a repository of code (a manifest such as `package.json`, `pyproject.toml`, `Cargo.toml` or `go.mod` with code beside it, or mostly code), a page is written the same way, from the functions, classes and types of its files, and with three things more:
  - *Its contents* are proposed from the parts of the repository (its packages, or its folders when it has one package): what each manifest and README says, what the code declares for others, and which part imports which. A file `.devin/wiki.json` at the top of the repository steers them, as it does DeepWiki: its `repo_notes` are given to the model, and when it lists `pages`, those are the pages, each below its `parent`.
  - *Its diagrams* are Mermaid that code writes. One shows which of the parts a page speaks of import which, and follows the code with no request to the model. The other is a flow (what calls or passes on what): the model picks its steps from the page's own sentences, each name must stand in the code and in the sentence, and each step is checked like a sentence. A step that is not kept is told in the report; a flow of fewer than two is not drawn. A diagram a person changed is theirs.
  - *Its sources* name the lines of the words. In a project with a git repository they also name the last commit, as a link to the lines on GitHub, GitLab or Codeberg when the commit was pushed there. A file changed since that commit names none. A new commit writes no page again by itself: only those whose sources say something else.
- **In the explorer**: where each page stands (planned, writing, out of date, nothing found, failed) and, in the context menus, Write a Site from This Folder…, Read as a Website, Write the Site, Edit the Contents, Write This Page Again, Rewrite with a Remark…, Measure What It Uses of Its Files…, Add the Facts Left Out (on the report) and Stop Writing. On the health report: Do What Is Ticked… and Check Again.
- **When a source changes**, the pages of the sites written here are brought up to date by a job of the runtime's own once the files rest (setting `quiet`), at most `limit` pages at a time. A page a person edited is then only marked. With no model answering (its key is held by a page of the owner's), nothing starts until the next change or Write.
- **For agents**: the skill `sites` (the assistant's `AgentPlugin`) says how a site is started, kept and added to; every session is told a line on it, and never to change a site's pages with file commands.
- **New Site** takes documents of any storage. A mistake keeps the dialog open, with what was given.

## Requires

- `@statewalker/fragment.build` (`Products`): the files' text, cut in pieces, kept up to date.
- `@statewalker/fragment.build-notebooks` and `@statewalker/fragment.preview`, used when the application has them, to build the site and show it.
- `@statewalker/system.agents` (`Model`): the owner's model.
- `@statewalker/system.files`, `@statewalker/system.jobs`, `@statewalker/system.workbench`, `@statewalker/system.l10n`; a host that runs Workflows.
- `@statewalker/fragment.markdown` draws a page's text, and `@statewalker/fragment.peershare` gives the website its address (its session shell must be served there; see `apps/chat/scripts/build.ts`).

## Use

```ts
const app = await testApplication([l10n, workbench, files, jobs, build, agents, sites]);
await app.run(WriteFile, { uri: "resource://notes/src/contract.md", text: "The budget agreed is 1200 euros." });
const { uri, job } = await app.run(NewSite, { from: "resource://notes/src", name: "Works", write: true });
await app.run(SiteStatus, { uri }); // { title: "Works", pages: [{ title: "Budget", state: "writing", … }] }
```

An application includes it by listing `org.statewalker.sites` and `org.statewalker.build` in `Application.fragments`.

## How a page is written

1. **Evidence.** For each topic, its pieces are searched by their words, and the model judges the best of them: which speak of the topic, what each says, and which words prove it. A fact is kept only when its file holds those words exactly. What the topic still misses is searched again, three times at most. A piece judged once is not judged again until its text changes.
2. **Nothing new, nothing written.** A page is written only when its topics or its evidence are others than it was written from.
3. **Writing.** Each topic is written from its facts alone, and each sentence names those it rests on. Facts that disagree are both given.
4. **Verification.** Code checks that each reference holds its words, that every number stands in them, and that a number worked out from others is right, step by step. Another request, which sees only the sentences, the words they rest on and what stands above these (how the document begins or the names of its columns, the headings, the name of the sheet), judges whether they say it. A heading tells what the words are about; no sentence may rest on one alone. A third looks at the section as a whole for sentences off the topic, repeated, about its sources, or contradicting each other. One that fails is written again once, checked again, and removed if it fails again. What stays is then looked at once for sentences that spoke of one removed ("It moved because…"): each is written again, or stays as it was when that fails.
5. **Between pages.** Sentences of different topics that speak of the same things are compared, and those that cannot both be true are listed in the report, `verification.md`, with twenty statements picked at random for a person to check.

The model does part of the verification, and can be wrong: the report says so. So it is for a measurement: it lists the facts of each passage, sorts them into the topics, and looks for each one among the site's sentences nearest to it; code only checks that a fact's words stand in its file, and counts. Where a run stands is kept in the site's `.site/state.json` (a measurement's in `.site/coverage.json`, a check's in `.site/health.json`) after each request, so a run cut by a restart goes on from there. That file is the members' like the pages: evidence in it is checked against the files again before it is used.

## Test

- `tests/sites.test.ts`, with a model that follows rules: planted statements without support, with a wrong number, a wrong total or a wrong reference are removed; a change rewrites its pages only; a person's text stays; two sites that do not start each other; pages that only get marked; failures; a new site.
- `tests/access.test.ts`: a file hidden from some of the site's readers is never used; states and actions per member; the report after a file was hidden; a run that goes on after the runtime slept, or whose steps are taken twice at once; the dialogs.
- `tests/view.test.ts`: the Sites view through a site's writing, a failure, its removal; what each member sees; a new site asked for from it.
- `tests/edit.test.ts`: each change of a contents page's text, and what is refused. `tests/contents.test.ts`: the contents view, its dialogs, two changes at once, a viewer. `tests/client.test.tsx`: the tree, its keys and its focus (jsdom).
- `tests/website.test.tsx`: what the website's address answers and refuses, its citations, and its frame (jsdom).
- `tests/notebooks.test.ts`: a site built as notebooks: its menu, its citations, what is left out, code in a file's words; written, listed and followed once it is a project.
- `tests/given.test.ts`: a page given: its marks, its citations, what is refused, and that it stays as it is.
- `tests/repository.test.ts`: the parts of a repository in several languages, its steering file, and the contents proposed from them. `tests/diagrams.test.ts`: what is drawn, and what is not. `tests/commits.test.ts`: lines and commits of sources, in a git repository.
- `tests/charts.test.ts`: charts against their tables, the words of a cell, the copies of tables.
- `tests/coverage.test.ts`: the figures against a count by hand; nothing asked twice; facts ticked and added; a person's text; a file hidden since; a model that goes away; who is offered what.
- `tests/health.test.ts`: a new file proposed as a topic; pages linked; a statement a newer file contradicts, and what is no proposal; the ticks and the dialog; the log; a file hidden since. A script that runs the check is in `apps/code-studio/tests/wiki.test.ts`.
- `tests/run.test.ts`: a run stopped around a page's writing, with the page or its files changed meanwhile; a page that cannot be written; one that stood there before.
- `tests/core.test.ts`: contents, masks, words, pages and the checks of code. `tests/contract.test.ts`: the contract and the texts in every language (de, fr, ru).

They run in the Node host. `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.charts`](../org.statewalker.charts), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.markdown`](../org.statewalker.markdown), [`org.statewalker.peershare`](../org.statewalker.peershare), [`org.statewalker.preview`](../org.statewalker.preview), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.jobs`](../system.jobs), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.reports`](../org.statewalker.reports), [`org.statewalker.summaries`](../org.statewalker.summaries), [`org.statewalker.wiki`](../org.statewalker.wiki), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
