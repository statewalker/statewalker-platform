---
description: "The categories and tags that commands are grouped by, and which commands each capability holds."
---

# Categories and tags of commands

Every command has one category and its tags. Agents find commands by them, menus and places take views by them, and a token for an outside agent is to choose commands by them. All three read the same words, so the words mean one thing.

## The words

- **Category**: one broad name, as people read it. There are seven.
- **Subject**: the first word of a tag, such as `git`. Each belongs to one category.
- **Capability**: a subject with an action, `git.read`, and more detail where a subject has many commands: `git.write.branches`. A command has one.

| Action | What the command does |
| --- | --- |
| `read` | answers, and changes nothing. Its `access` is never `"write"` |
| `write` | makes, changes or removes what the subject is about |
| `run` | starts or stops work |
| `share` | lets something leave the application: a push, a deployment, an address for guests |
| `manage` | sets the subject up: connections, rights, settings, what runs by itself |

A command that only opens something on a person's page has the subject alone: `git` opens the Git view. Such a command isn't exposed to MCP or to programs. A view may have a broad word too, its category in small letters (`development`), by which places and the View menu take it. `about` beside it places a view that tells of the file in front.

Choose the action by what the command does, not by its `access`: leaving a workspace needs no more than `"read"`, and it is `members.manage`.

## What a tag can't do

**Of a command's tags, only a capability may ever choose it for an outside agent.** `isCapability` of `@statewalker/core.sdk` tells it from the other tags. So a word added to find a command, or to place its view, gives nobody anything.

These tags tell the code something. They are not capabilities:

| Mark | What it does |
| --- | --- |
| `agents.ask-first` | an agent's call asks its person first, though writing is allowed |
| `agents.sends-out` | what the command is given, or what it starts, may leave the application: once its agent's conversation read restricted data, a call asks its person first. A `*.share` and a tool of an outside server count without it (`sendsOut` of `@statewalker/core.sdk`) |
| `outside.<server>` | the command is a tool of an outside server, which named it |
| `code.fix` | the Problems view offers the command beside a build with errors |
| `code.problems` | the Problems view asks the command about each file open in an editor |

A capability gives no right by itself: `access` and `expose` decide who may call.

## Categories and subjects

A fragment of ours takes its words from this list, kept in `scripts/command-words.ts`. [Adding a word](#adding-a-word) says when it may grow.

<!-- generated:words, by pnpm run docs -->

| Category | About | Subjects |
| --- | --- | --- |
| **Files** | files, and what is found and read in them | `charts`: charts made of tables<br>`drawings`: drawings of shapes, texts and arrows<br>`maps`: maps, and the base maps they are drawn on<br>`extractions`: tables filled from files by a model<br>`files`: files and folders<br>`indexes`: the indexes that searches use<br>`links`: links, mentions and tags between notes<br>`projects`: projects, their kinds and templates<br>`search`: searches in files<br>`storages`: storages where folders are kept<br>`summaries`: summaries of folders<br>`tables`: data files and databases asked in SQL<br>`trash`: deleted files, until they are gone for good<br>`versions`: versions of documents, and comparisons |
| **Notes** | what a person writes down | `notes`: notes<br>`todos`: todos |
| **Assistant** | the assistant, and what it makes from documents | `assistant`: the assistant's session and its approvals<br>`chats`: chats<br>`collections`: collections of documents that a chat rests on<br>`commands`: the commands themselves, and skills<br>`models`: the model, its key and its usage<br>`reports`: reports<br>`servers`: outside servers that bring tools<br>`sites`: sites written from files<br>`wikis`: wikis, and answers from them |
| **Development** | making programs | `build`: builders, builds and their problems<br>`code`: source code as its language sees it<br>`deploy`: deployments and their releases<br>`git`: git repositories<br>`preview`: the page of a project, running<br>`scripts`: scripts, their runs, data and rights<br>`tests`: tests of a project<br>`workers`: the Worker of a project |
| **Sharing** | other people and other places | `messages`: rooms and messages<br>`members`: the people of the workspace<br>`peers`: the peers that reach the runtime<br>`peershare`: services shared with guests<br>`sync`: folders kept the same in two places |
| **Activity** | what goes on | `jobs`: work in the background<br>`processes`: processes, their runs and requests |
| **Workspace** | the application itself | `fragments`: the fragments installed<br>`help`: the help<br>`settings`: settings, language and look<br>`workbench`: the page: its views, tabs and notices |

<!-- /generated:words -->

## Adding a word

Five principles decide every case:

1. **Use a word that exists, as long as it tells the truth.** Each new word makes the others harder to choose from, for people and for agents.
2. **A word names what people work with**, not the fragment, the product or the technology behind it. S3 and Azure are both `storages`.
3. **One thing, one word.** A word that overlaps another, or means the same, isn't added.
4. **What a token may do never grows unseen.** A word that grants something is judged as a right, not as a label.
5. **A word keeps its meaning for good.** Tokens, places and menus name it.

| Word | How open | Who decides | Where |
| --- | --- | --- | --- |
| Category | nearly closed | the owner of the platform, as a recorded decision | `CATEGORIES`, the test, and a broad word of views with its place, menu group and translations |
| Subject | open | the author, in the pull request that brings its first command | `CATEGORIES`, in one category |
| Action | closed | the owner of the platform, as a recorded decision | `CAPABILITY_ACTIONS` of core.sdk |
| Detail (`git.write.branches`) | open | the author and the reviewer | the command's tag alone |
| Mark (`agents.ask-first`) | only with code that reads it | the author and the reviewer | `MARKS`, and a constant in the `api.ts` of the fragment that reads it |

### A category

Add one only when all of these hold:

- at least three subjects, of more than one fragment, fit no category without bending its meaning;
- a person would look for them together, as something they do in the application;
- it can be told from every other category in one short sentence.

Don't add one for a single fragment, a product, a technology, or a use case such as a household or research. A use case is a perspective: it chooses among the places there are. If one category has grown too long to read, look first for subjects that belong elsewhere.

### A subject

Add one when its commands are about a thing that no subject names. To be sure, ask: **would somebody let an agent do this, and not what the nearest subject holds?** If so, it is a subject of its own. `trash` is one: who may change files need not be able to empty the trash.

Don't add one:

- for an action (`export`, `import`): that is an action or a detail of the thing exported;
- for a part of a subject: that is a detail;
- for a fragment, because it is new. Two fragments about the same thing share the subject, as `sync` does;
- when it fits two categories. Then it is two things, or its name is too wide.

It is small letters, digits and hyphens, the plural for things one counts (`reports`), and never an action, a mark or a category's name with another meaning.

### A detail

Add one when a capability holds more than about fifteen commands, or when somebody would grant one part without the other: `scripts.read.data` and `scripts.read.access`. A token for `scripts.read.*` still covers both, so a detail can be added later. One level is enough.

### An action

The five cover what a command can do to its subject. When a command seems to need a sixth, it usually does two things, and is better as two commands. A new action would change what every token is asked for.

### Changing or removing a word

Once tokens for outside agents exist, **renaming a word, or moving a command to another capability, is a change of rights**: its pull request says so, and a token given before doesn't follow by itself. A word that is no longer used leaves the list, and isn't used again for something else.

### A fragment made elsewhere

It takes one of the seven categories. It uses a subject of ours when its commands are about the same thing, else a subject of its own. It makes no category and no action: a tag with an unknown action is no capability, and grants nothing.

## Capabilities

What each holds today. When a change moves a command in here, or gives it another line, look at it as at a change of rights.

<!-- generated:capabilities, by pnpm run docs -->

| Capability | Exposed to agents or programs | For people and code only |
| --- | --- | --- |
| `assistant.manage` |  | `org.statewalker.assistant/give-connections` |
| `assistant.read` | `org.statewalker.assistant/ask-connection`<br>`org.statewalker.assistant/ask-user`<br>`org.statewalker.assistant/get-context` | `org.statewalker.assistant/approvals`<br>`org.statewalker.assistant/connections`<br>`org.statewalker.assistant/first-questions`<br>`org.statewalker.assistant/history`<br>`org.statewalker.assistant/reads`<br>`org.statewalker.assistant/waiting-calls` |
| `assistant.run` |  | `org.statewalker.assistant/send`<br>`org.statewalker.assistant/stop`<br>`org.statewalker.assistant/turn` |
| `assistant.write` |  | `org.statewalker.assistant/answer-approval`<br>`org.statewalker.assistant/clear`<br>`org.statewalker.assistant/decide-calls`<br>`org.statewalker.assistant/undo-run`<br>`org.statewalker.assistant/undo-series` |
| `build.manage` | `org.statewalker.build/configure-builder` |  |
| `build.read` | `org.statewalker.build/list-builders`<br>`org.statewalker.build/problems`<br>`org.statewalker.build/status` |  |
| `build.run` | `org.statewalker.build/build`<br>`org.statewalker.build/clean` | `org.statewalker.build-fragment/release`<br>`org.statewalker.build/rebuild` |
| `charts.read` |  | `org.statewalker.charts/chart` |
| `chats.read` |  | `org.statewalker.chat/find-files`<br>`org.statewalker.chat/find`<br>`org.statewalker.chat/history`<br>`org.statewalker.chat/list`<br>`org.statewalker.chat/name-files` |
| `chats.run` |  | `org.statewalker.chat/ask-new`<br>`org.statewalker.chat/send`<br>`org.statewalker.chat/stop` |
| `chats.write` |  | `org.statewalker.chat/delete`<br>`org.statewalker.chat/keep-answer`<br>`org.statewalker.chat/let-go`<br>`org.statewalker.chat/mode`<br>`org.statewalker.chat/new`<br>`org.statewalker.chat/rename`<br>`org.statewalker.chat/rest-on`<br>`org.statewalker.chat/restore`<br>`org.statewalker.chat/undo-turn` |
| `code.read` | `org.statewalker.typescript/definition`<br>`org.statewalker.typescript/diagnostics`<br>`org.statewalker.typescript/quick-info`<br>`org.statewalker.typescript/references`<br>`org.statewalker.typescript/symbols` | `org.statewalker.typescript/completions`<br>`org.statewalker.typescript/format`<br>`org.statewalker.typescript/lsp` |
| `code.run` | `org.statewalker.developer/check` |  |
| `code.write` | `org.statewalker.typescript/rename` | `org.statewalker.developer/fix` |
| `collections.read` | `org.statewalker.collections/documents`<br>`org.statewalker.collections/list` | `org.statewalker.collections/get` |
| `collections.write` | `org.statewalker.collections/change`<br>`org.statewalker.collections/make` | `org.statewalker.collections/add-to`<br>`org.statewalker.collections/own-folder`<br>`org.statewalker.collections/remove`<br>`org.statewalker.collections/restore` |
| `commands.read` | `org.statewalker.assistant/choose-commands`<br>`org.statewalker.assistant/read-skill`<br>`org.statewalker.search/find-commands` |  |
| `deploy.manage` |  | `org.statewalker.deploy/remove` (admin) |
| `deploy.read` | `org.statewalker.deploy/list` |  |
| `deploy.share` | `org.statewalker.deploy/deploy`<br>`org.statewalker.deploy/use-release` | `org.statewalker.deploy/visitors` (admin) |
| `deploy.write` |  | `org.statewalker.deploy/export` (admin) |
| `drawings.read` | `org.statewalker.drawing/read`<br>`org.statewalker.floor-plan/show` |  |
| `drawings.write` | `org.statewalker.drawing/edit`<br>`org.statewalker.drawing/new`<br>`org.statewalker.drawing/redo`<br>`org.statewalker.drawing/save-svg`<br>`org.statewalker.drawing/undo` | `org.statewalker.floor-plan/new` |
| `extractions.manage` |  | `org.statewalker.extractions/allow` (admin)<br>`org.statewalker.extractions/ask-allow` (admin)<br>`org.statewalker.extractions/forbid` (admin) |
| `extractions.read` | `org.statewalker.extractions/status` | `org.statewalker.extractions/export`<br>`org.statewalker.extractions/grid`<br>`org.statewalker.extractions/locate` |
| `extractions.run` | `org.statewalker.extractions/run`<br>`org.statewalker.extractions/suggest`<br>`org.statewalker.extractions/try` | `org.statewalker.extractions/ask`<br>`org.statewalker.extractions/new` |
| `extractions.write` |  | `org.statewalker.extractions/change-column` |
| `files.manage` |  | `system.files/configure-default-editor` |
| `files.read.content` | `org.statewalker.office/read-cells`<br>`org.statewalker.pdf-tools/read-form`<br>`system.files/read-document`<br>`system.files/read` | `org.statewalker.transcripts/read-phrases`<br>`system.files/baseline`<br>`system.files/download` |
| `files.read.info` | `system.files/changes`<br>`system.files/info`<br>`system.files/list`<br>`system.files/mime-type`<br>`system.files/stat`<br>`system.files/views-of` | `org.statewalker.office/can-edit`<br>`system.files/actions-for`<br>`system.files/editors-for`<br>`system.files/find-files`<br>`system.files/watch` |
| `files.write.content` | `org.statewalker.document-tools/convert`<br>`org.statewalker.document-tools/join`<br>`org.statewalker.transcripts/transcribe`<br>`org.statewalker.translate/translate`<br>`org.statewalker.translate/update-translation`<br>`system.files/edit-document`<br>`system.files/edit`<br>`system.files/new-document`<br>`system.files/write` | `org.statewalker.office/prepare-save`<br>`system.files/save` |
| `files.write.organize` | `system.files/copy-to`<br>`system.files/delete`<br>`system.files/duplicate`<br>`system.files/move-to`<br>`system.files/move`<br>`system.files/new-file`<br>`system.files/new-folder`<br>`system.files/rename` | `system.explorer/drop`<br>`system.files/copy`<br>`system.files/cut`<br>`system.files/paste`<br>`system.files/place-files`<br>`system.files/upload` |
| `files.write.pdf` | `org.statewalker.pdf-tools/arrange`<br>`org.statewalker.pdf-tools/compress`<br>`org.statewalker.pdf-tools/fill-form`<br>`org.statewalker.pdf-tools/from-pictures`<br>`org.statewalker.pdf-tools/make-searchable`<br>`org.statewalker.pdf-tools/merge`<br>`org.statewalker.pdf-tools/redact`<br>`org.statewalker.pdf-tools/split`<br>`org.statewalker.pdf-tools/to-pictures` | `org.statewalker.pdf-tools/protect`<br>`org.statewalker.pdf-tools/sign`<br>`org.statewalker.pdf-tools/unprotect` |
| `files.write.pictures` | `org.statewalker.image-tools/clean`<br>`org.statewalker.image-tools/convert`<br>`org.statewalker.image-tools/edit`<br>`org.statewalker.image-tools/hide`<br>`org.statewalker.image-tools/watermark` |  |
| `files.write.web` | `org.statewalker.web-pages/add-page`<br>`org.statewalker.web-pages/add-text`<br>`org.statewalker.web-pages/read-again` |  |
| `fragments.manage` |  | `org.statewalker.build-fragment/run-here`<br>`system.fragments/add-repository` (admin)<br>`system.fragments/block` (admin)<br>`system.fragments/dismiss` (admin)<br>`system.fragments/install` (admin)<br>`system.fragments/remove-repository` (admin)<br>`system.fragments/remove` (admin)<br>`system.fragments/rollback` (admin) |
| `fragments.read` | `system.fragments/list`<br>`system.fragments/plan`<br>`system.fragments/proposals`<br>`system.fragments/repositories`<br>`system.fragments/search` |  |
| `fragments.share` |  | `system.fragments/publish` |
| `fragments.write` | `system.fragments/propose` |  |
| `git.read` | `org.statewalker.git/branches`<br>`org.statewalker.git/commit-files`<br>`org.statewalker.git/diff`<br>`org.statewalker.git/log`<br>`org.statewalker.git/remotes`<br>`org.statewalker.git/status` | `org.statewalker.git/checkpoints` |
| `git.share` | `org.statewalker.git/push`<br>`org.statewalker.git/sync` |  |
| `git.write.branches` | `org.statewalker.git/branch-create`<br>`org.statewalker.git/branch-delete`<br>`org.statewalker.git/merge-abort`<br>`org.statewalker.git/merge`<br>`org.statewalker.git/resolve`<br>`org.statewalker.git/switch` |  |
| `git.write.checkpoints` |  | `org.statewalker.git/checkpoint-restore`<br>`org.statewalker.git/checkpoint` |
| `git.write.commits` | `org.statewalker.git/commit`<br>`org.statewalker.git/discard`<br>`org.statewalker.git/ignore`<br>`org.statewalker.git/init`<br>`org.statewalker.git/restore`<br>`org.statewalker.git/stage`<br>`org.statewalker.git/unstage` |  |
| `git.write.remotes` | `org.statewalker.git/bundle-export`<br>`org.statewalker.git/bundle-import`<br>`org.statewalker.git/clone`<br>`org.statewalker.git/fetch`<br>`org.statewalker.git/pull`<br>`org.statewalker.git/remote-add`<br>`org.statewalker.git/remote-remove` |  |
| `git.write.versions` | `org.statewalker.git/close-version`<br>`org.statewalker.git/open-version` |  |
| `help.read` | `system.help/find`<br>`system.help/read` |  |
| `indexes.manage` | `org.statewalker.search/create-index`<br>`org.statewalker.search/remove-index`<br>`org.statewalker.search/update-index` |  |
| `indexes.read` | `org.statewalker.search/status`<br>`org.statewalker.search/unread` |  |
| `indexes.run` | `org.statewalker.search/reindex` |  |
| `jobs.read` | `system.jobs/get`<br>`system.jobs/list` |  |
| `jobs.run` | `system.jobs/cancel` |  |
| `links.read` | `org.statewalker.notes/links`<br>`org.statewalker.notes/map`<br>`org.statewalker.notes/mentions`<br>`org.statewalker.notes/tagged`<br>`org.statewalker.notes/tags` |  |
| `maps.read` | `org.statewalker.geo-layers/describe`<br>`org.statewalker.geo-layers/find`<br>`org.statewalker.map-archives/find-area`<br>`org.statewalker.map-archives/list`<br>`org.statewalker.maps/read` |  |
| `maps.write` | `org.statewalker.geo-layers/change`<br>`org.statewalker.geo-layers/redo`<br>`org.statewalker.geo-layers/turn-tiles`<br>`org.statewalker.geo-layers/undo`<br>`org.statewalker.map-archives/download`<br>`org.statewalker.map-archives/plan`<br>`org.statewalker.map-archives/remove`<br>`org.statewalker.maps/change`<br>`org.statewalker.maps/new` |  |
| `members.manage` |  | `system.members/cancel-invitation` (admin)<br>`system.members/leave`<br>`system.members/remove` (admin)<br>`system.members/set-role` (admin) |
| `members.read` |  | `system.members/invitations` (admin)<br>`system.members/list` |
| `models.manage` |  | `org.statewalker.transcripts/forget-service-key` (admin)<br>`org.statewalker.transcripts/set-service-key` (admin)<br>`system.agents/clear-key` (admin)<br>`system.agents/set-key` (admin) |
| `models.read` |  | `system.agents/missing`<br>`system.agents/status`<br>`system.agents/usage` (admin) |
| `notes.read` | `org.statewalker.markdown/recent`<br>`org.statewalker.notes-export/list`<br>`org.statewalker.notes/list` | `org.statewalker.markdown/outline`<br>`org.statewalker.notes/copy` |
| `notes.write` | `org.statewalker.notes/add`<br>`org.statewalker.notes/daily-note`<br>`org.statewalker.notes/remove` | `org.statewalker.markdown/save`<br>`org.statewalker.notes/new-note`<br>`org.statewalker.notes/restore` |
| `notes.write.export` | `org.statewalker.notes-export/export-slowly`<br>`org.statewalker.notes-export/export` | `org.statewalker.notes-export/open` |
| `peers.read` |  | `system.peers/list` |
| `peers.share` |  | `system.peers/expose` (admin)<br>`system.peers/unexpose` (admin) |
| `peershare.manage` |  | `org.statewalker.peershare/set-default`<br>`org.statewalker.peershare/set-name` |
| `peershare.read` |  | `org.statewalker.peershare/sharer` |
| `peershare.share` |  | `org.statewalker.peershare/add-service`<br>`org.statewalker.peershare/edit-service`<br>`org.statewalker.peershare/remove-service`<br>`org.statewalker.peershare/restore-service`<br>`org.statewalker.peershare/toggle-service` |
| `preview.read` | `org.statewalker.preview/read-page` |  |
| `preview.run` | `org.statewalker.preview/use-page` |  |
| `processes.read` | `org.statewalker.fsm-process/download-files`<br>`org.statewalker.fsm-process/processes`<br>`org.statewalker.fsm-process/runs` |  |
| `processes.run` | `org.statewalker.fsm-process/cancel`<br>`org.statewalker.fsm-process/start`<br>`org.statewalker.fsm-process/terminate` (admin) |  |
| `processes.write` | `org.statewalker.fsm-process/answer`<br>`org.statewalker.fsm-process/decline` | `org.statewalker.fsm-process/import-run` (admin) |
| `projects.read` | `org.statewalker.build/templates`<br>`system.files/natures`<br>`system.files/project-of`<br>`system.files/projects` |  |
| `projects.write` | `org.statewalker.build/new-project`<br>`org.statewalker.developer/make`<br>`system.files/open-as-project`<br>`system.files/set-natures` | `org.statewalker.build-fragment/new` |
| `reports.read` | `org.statewalker.reports/list`<br>`org.statewalker.reports/recipes` |  |
| `reports.write` | `org.statewalker.reports/again`<br>`org.statewalker.reports/make`<br>`org.statewalker.reports/save-as` | `org.statewalker.reports/forget`<br>`org.statewalker.reports/remove`<br>`org.statewalker.reports/restore`<br>`org.statewalker.reports/retry` |
| `scripts.manage.access` |  | `org.statewalker.scripts/remove-source` (admin)<br>`org.statewalker.scripts/remove-variable`<br>`org.statewalker.scripts/set-grant` (admin)<br>`org.statewalker.scripts/set-source` (admin)<br>`org.statewalker.scripts/set-variable` |
| `scripts.manage.schedules` | `org.statewalker.scripts/remove-schedule`<br>`org.statewalker.scripts/set-schedule` |  |
| `scripts.manage.versions` | `org.statewalker.scripts/set-deploy`<br>`org.statewalker.scripts/set-page`<br>`org.statewalker.scripts/use-version` |  |
| `scripts.read.access` | `org.statewalker.scripts/list-sources`<br>`org.statewalker.scripts/list-variables`<br>`org.statewalker.scripts/read-grant` |  |
| `scripts.read.data` | `org.statewalker.scripts/list-data`<br>`org.statewalker.scripts/query-data`<br>`org.statewalker.scripts/read-blob` |  |
| `scripts.read.runs` | `org.statewalker.scripts/list`<br>`org.statewalker.scripts/read-run`<br>`org.statewalker.scripts/runs`<br>`org.statewalker.scripts/versions` |  |
| `scripts.run` | `org.statewalker.scripts/run`<br>`org.statewalker.scripts/stop` | `org.statewalker.scripts/resume`<br>`org.statewalker.scripts/run-file` |
| `scripts.write.data` | `org.statewalker.scripts/change-data`<br>`org.statewalker.scripts/copy-data`<br>`org.statewalker.scripts/delete-blob` | `org.statewalker.scripts/erase-data` |
| `search.read` | `org.statewalker.search/block`<br>`org.statewalker.search/find-similar`<br>`org.statewalker.search/search-pattern`<br>`org.statewalker.search/search` |  |
| `servers.manage` |  | `org.statewalker.mcp-servers/add`<br>`org.statewalker.mcp-servers/refresh`<br>`org.statewalker.mcp-servers/remove-connection`<br>`org.statewalker.mcp-servers/remove`<br>`org.statewalker.mcp-servers/restore-connection`<br>`org.statewalker.mcp-servers/restore`<br>`org.statewalker.mcp-servers/save-connection` |
| `servers.read` |  | `org.statewalker.mcp-servers/list` |
| `settings.write` |  | `system.workbench/set-language`<br>`system.workbench/set-setting`<br>`system.workbench/toggle-theme` |
| `sites.read` | `org.statewalker.sites/list`<br>`org.statewalker.sites/status` |  |
| `sites.write` | `org.statewalker.sites/add-page`<br>`org.statewalker.sites/build`<br>`org.statewalker.sites/check`<br>`org.statewalker.sites/decide`<br>`org.statewalker.sites/edit`<br>`org.statewalker.sites/new`<br>`org.statewalker.sites/write` | `org.statewalker.sites/add-facts`<br>`org.statewalker.sites/measure`<br>`org.statewalker.sites/rewrite` |
| `storages.manage` |  | `system.files/configure-mount`<br>`system.files/edit-mount`<br>`system.files/mount-storage`<br>`system.files/mount`<br>`system.files/unmount`<br>`system.s3/add-connection`<br>`system.s3/edit-connection`<br>`system.s3/remove-connection` |
| `storages.read` | `system.files/storage-types` | `system.s3/list-connections` |
| `storages.run` | `system.files/reconnect` | `system.s3/test-connection` |
| `summaries.manage` |  | `org.statewalker.summaries/turn-off` (admin)<br>`org.statewalker.summaries/turn-on` (admin) |
| `summaries.read` | `org.statewalker.summaries/overview` | `org.statewalker.summaries/status` (admin) |
| `summaries.run` |  | `org.statewalker.summaries/update` (admin) |
| `sync.manage` | `org.statewalker.folder-sync/pair`<br>`org.statewalker.folder-sync/unpair` | `org.statewalker.file-sync/join`<br>`org.statewalker.file-sync/leave`<br>`org.statewalker.folder-sync/pair-with` |
| `sync.read` | `org.statewalker.file-sync/list`<br>`org.statewalker.folder-sync/list` |  |
| `sync.share` |  | `org.statewalker.file-sync/serve-read`<br>`org.statewalker.file-sync/serve-write`<br>`org.statewalker.file-sync/share` (admin)<br>`org.statewalker.file-sync/sync`<br>`org.statewalker.file-sync/unshare` (admin) |
| `sync.write` | `org.statewalker.folder-sync/resolve`<br>`org.statewalker.folder-sync/sync` | `org.statewalker.folder-sync/settle-deleted` |
| `tables.read` | `org.statewalker.sql-pages/read`<br>`org.statewalker.sql-tables/databases`<br>`org.statewalker.sql-tables/query`<br>`org.statewalker.sql-tables/tables` |  |
| `tables.run` | `org.statewalker.sql-tables/stop` |  |
| `tables.write` | `org.statewalker.sql-tables/change`<br>`org.statewalker.sql-tables/make`<br>`org.statewalker.sql-tables/save` |  |
| `tests.read` | `org.statewalker.build-tests/list` |  |
| `tests.run` | `org.statewalker.build-tests/run` |  |
| `todos.read` | `org.statewalker.todos/list` |  |
| `todos.write` | `org.statewalker.todos/add`<br>`org.statewalker.todos/finish` | `org.statewalker.todos/clear`<br>`org.statewalker.todos/restore` |
| `trash.read` |  | `system.files/list-trash` |
| `trash.write` |  | `system.files/delete-for-good`<br>`system.files/empty-trash`<br>`system.files/restore-from-trash` |
| `versions.read` | `org.statewalker.compare/folders`<br>`org.statewalker.compare/read`<br>`org.statewalker.doc-versions/compare`<br>`org.statewalker.doc-versions/parts`<br>`org.statewalker.doc-versions/versions` | `org.statewalker.doc-versions/download` |
| `versions.write` | `org.statewalker.doc-versions/name`<br>`org.statewalker.doc-versions/reconstruct`<br>`org.statewalker.doc-versions/restore`<br>`org.statewalker.doc-versions/save` |  |
| `wikis.read` | `org.statewalker.wiki/ask`<br>`org.statewalker.wiki/search`<br>`org.statewalker.wiki/wikis` | `org.statewalker.wiki/snapshot`<br>`org.statewalker.wiki/snapshots` |
| `wikis.run` |  | `org.statewalker.wiki/reindex` |
| `wikis.write` |  | `org.statewalker.wiki/delete-snapshot`<br>`org.statewalker.wiki/restore-snapshot`<br>`org.statewalker.wiki/run-report`<br>`org.statewalker.wiki/save-answer` |
| `workbench.read` | `system.workbench/list-perspectives` | `system.workbench/find-things` |
| `workbench.share` |  | `system.workbench/share-perspective` |
| `workbench.write` | `system.workbench/save-perspective` | `system.workbench/choose-perspective`<br>`system.workbench/delete-perspective`<br>`system.workbench/keep-view-state`<br>`system.workbench/notify`<br>`system.workbench/page-tabs`<br>`system.workbench/place-views` |
| `workers.manage` |  | `org.statewalker.workers/remove-variable`<br>`org.statewalker.workers/set-variable` |
| `workers.read` | `org.statewalker.workers/log`<br>`org.statewalker.workers/state` |  |
| `workers.write` |  | `org.statewalker.workers/clear-log`<br>`org.statewalker.workers/erase-data`<br>`org.statewalker.workers/restore-log` |

<!-- /generated:capabilities -->
