# @statewalker/fragment.developer

Makes the assistant a developer of the projects in the workspace. It tells the agent how to work and what the project's own rules are, gives it one command that builds a project and says everything that is wrong with it, and gives people two ways in: a sentence that becomes a project with a chat at work on it, and a button that hands a failing build to a chat.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.developer/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `check` | Check a Project | write | agent, mcp | `not-found` |
| `fix` | Fix With the Assistant | write |  | `not-found` |
| `make` | Make a Project From a Sentence | write | mcp | `no-model`, `no-template`, `no-storage`, `not-a-name` |
| `start` | Start From a Sentence | read |  |  |

**View types**

`org.statewalker.developer/start-page`

**Menu items and keys**

- `run`: Fix With the Assistant (`fix`)
- File: Start From a Sentence (`start`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `org.statewalker.assistant/questions` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `StartPanel`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `org.statewalker.build/build` (command), `org.statewalker.chat/new` (command)
<!-- provides:end -->

- **`start`** opens the start page, "What do you want to make?": a field, what the project starts from, and examples. With `empty` it opens only for a person who may write and sees no project yet, which is how an application's layout asks. While no agent would answer, the page says why, with the settings and **New Project…** beside it, and makes nothing.
- **`make`** goes from a sentence to a chat at work: it makes a project from the template (an application with a page, where the workspace has one) under a name taken from the sentence, builds it, shows its page in the preview, and opens a chat whose first message is the sentence. It answers once the assistant has begun. Over MCP a person's own token runs it; an agent's token does not, so no agent starts another.
- **`check`** builds a project, then answers in one list what the builders, the tests and the page say is wrong, each with its file and line, and what the page shows. The page is the caller's own open preview, so it has run in a real browser. What could not be checked is in `unchecked`, with the reason: no page is open, the project has no tests, nothing builds it. `ok` says only that nothing wrong was found in what was checked.
- **What the agent is told** in every session: read before a change, change little, check after each change, try on its page what a person will use, stop after three attempts at one error, say what was not checked, and commit, push, schedule or deploy only when asked. With a project in front it is told which one, and that project's rules.
- **An agent held to a part of a project** (a chat on chosen documents) has no `check` of it: what the builds and the tests say tells of the rest.
- **The project's rules** are the file `AGENTS.md` at its root, up to 12,000 characters. It is read as the user's agent: a file hidden from agents is not told. The rules say how to work in the project; they do not widen what an agent may do.
- **First questions** of a new chat, about the project in front: why it does not build, what it does, what is worth improving; or how to start, where there is no project yet.
- **"Fix With the Assistant"** in the Run menu, and the button beside a failing build in the Problems view, open a chat whose message names the first five errors. The person reads it, changes it and sends it.

## Requires

- `@statewalker/fragment.assistant` (`AgentPlugin`, `Questions`) and `@statewalker/fragment.chat` (`NewSession` with a draft, `AskNew`).
- `@statewalker/fragment.build` for the builds, their problems and the templates of projects.
- Used where the application has them: `@statewalker/fragment.build-tests` (`ListTests`), `@statewalker/fragment.preview` (`ReadPage`, `UsePage`, `ShowPreview`) and `@statewalker/system.help` (`FindHelp`, `ReadHelp`).
- `@statewalker/system.files`, `@statewalker/system.workbench` (the project a person works in) and `@statewalker/system.l10n`.

## Use

Ask for a check, as an agent does after each change:

```ts
import { Check } from "@statewalker/fragment.developer/api";

const { ok, errors, page, unchecked } = await app.run(Check, { project: "rain" });
// ok: false
// errors: [{ from: "Notebooks", message: "Unexpected token", uri: "resource://notes/rain/index.md", line: 6 }]
// unchecked: ["The page: it shows once the build works"]
```

Make an application from a sentence, as the start page does:

```ts
import { Make } from "@statewalker/fragment.developer/api";

const { project, chat } = await app.run(Make, { text: "A list of errands for us" });
// project: "resource://notes/errands", its page in the preview; chat: where the assistant works on it
```

An application lists the fragment beside those it joins, as `apps/code-studio` does. A project tells agents its rules in `AGENTS.md`:

```md
Amounts are in euros, with two decimals.
Every chart names its source under it.
```

## Test

- `tests/check.test.ts` (Node, with stand-ins for what builds, tests and shows a project): a project that works; errors of the build, of a test and of the page, each at its line; what could not be checked; a long list cut; a project hidden from agents.
- `tests/assistant.test.ts`: what an agent is told, with the rules of the project in front, cut when they are long and left out when hidden; the first questions; the chat opened with the errors written and nothing sent.
- `tests/start.test.ts`: the name taken from a sentence, the project, its page and the chat made from it, and nothing made while no agent answers; `tests/client.test.tsx`: the start page itself. `node scripts/run.ts from-sentence` in `apps/code-studio` runs it in a browser.
- `tests/contract.test.ts` and `tests/l10n.test.ts`: the commands' contract, and the translations complete.
- `apps/code-studio/tests/agents.test.ts` runs it with the real builders and an agent, on each host that runs agents.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-tests`](../org.statewalker.build-tests), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.preview`](../org.statewalker.preview), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.help`](../system.help), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
