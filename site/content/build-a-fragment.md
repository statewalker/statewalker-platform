---
title: Build a fragment
description: "From a copied folder to a fragment with commands, a view and its translations, tested through its commands and running in an application on every host."
agentSummary: "The steps to build a fragment, on org.statewalker.todos: copy the template's fragment org.statewalker.hello, write its contract (src/api.ts: id and tokens), test it through its commands first, keep its state in its server half, write the commands, describe its view (A2UI), put it together with defineFragment, translate it (its <id>.l10n sidecar, the package's ./l10n entry), document it (the README template, pnpm run docs), add it to an application, run it on every host. Each step is also an agent skill in .claude/skills/ (create-fragment, add-command, add-view, add-adapter, compose-app, run-on-hosts)."
---

A fragment is one package in `fragments/<id>/`. This page builds one the way the platform's own
fragments are built, using [`org.statewalker.todos`](/modules/fragments/org.statewalker.todos/)
as the running example: a todo list that people and agents add to, kept in the fragment's own
storage, with a view. Every file shown here is the real one on `main`.

The same steps are agent skills in the repository, [`.claude/skills/`](https://github.com/statewalker/statewalker-platform/tree/main/.claude/skills):
an agent given only those skills and the repository builds a fragment, puts it in an application
and runs it on Node, workerd and in the browser. The [last section](#the-same-steps-as-agent-skills)
lists them.

:::note
This page builds with the API on `main`. The [fragment guide](/guide/) explains every part of a
fragment, with diagrams, on the declaration API as amended on 2026-12-21 (prototyped, not yet on
`main`), and [For agents](/guide/10-for-agents/) gives its rules, file templates and checklist.
:::

## 1. Copy the template's fragment

[`org.statewalker.hello`](/modules/fragments/org.statewalker.hello/) is the fragment to copy. Its
id becomes your folder's name and its package `@statewalker/fragment.<name>`. From the repository's
root:

```sh
mkdir fragments/org.statewalker.<name>
git archive HEAD:fragments/org.statewalker.hello | tar -x -C fragments/org.statewalker.<name>
# rename "name", "description", "homepage" and "repository.directory" in its package.json, then:
pnpm install
pnpm --filter "@statewalker/fragment.<name>^..." run build   # the packages it uses
```

The layout stays as hello's: `src/api.ts` (its contract), one file per role (`commands.ts`,
`views.ts`, `server.ts`, `client.ts`), `src/index.ts` (the fragment), `tests/`, a `README.md`.

## 2. Write its contract

`src/api.ts` names everything the fragment offers: its id, and one token per command. A token
carries who may run the command (`access`), whether agents and MCP get it as a tool (`expose`)
and the JSON Schema of its input. Every key is built from the id.

```ts src="fragments/org.statewalker.todos/src/api.ts"
```

`ListTodos` and `AddTodo` are exposed to agents, `ClearTodos` is not: an agent's token can list
and add, never clear. `access: "read"` lets a viewer run a command; the default is `write`, for
editors and the owner.

The copied files still use hello's tokens, so empty them before going on: `src/index.ts` becomes
`defineFragment({ id: ID, version: "1.0.0", title: "Todos", requires: [L10n, Views], contributes: () => [] })`,
`commands.ts`, `views.ts`, `server.ts` and `client.ts` lose hello's code, and hello's tests go
(the next step writes yours). The package then loads, and does nothing yet.

## 3. Test it through its commands, first

A fragment is tested the way everyone uses it: through its commands, on a small application of
the fragment and what it requires, in an app runtime of the in-process Node host.
`testApplication` makes one. Write the tests first and watch them fail with
`No command "org.statewalker.todos/add"`, then write the code that makes them pass.

```ts src="fragments/org.statewalker.todos/tests/app.test.ts"
```

`app.sleep()` puts every object to sleep, so the next call reads the list back from storage. The
last test opens the view on a subscriber connection, as a page does, types into its field and
presses its buttons.

## 4. Keep its state in its server half

The server half is the fragment's own instance, a Durable Object on every host. Its methods get
the instance's storage first (`kv`, and `storage` for SQL tables of its own), and their
results survive the runtime's sleep.

```ts src="fragments/org.statewalker.todos/src/server.ts"
```

## 5. Write the commands

Each command checks its input, calls the server half and returns its result. Errors are
translated: the English text is written where it is used, other languages come from the
fragment's translations (step 8).

```ts src="fragments/org.statewalker.todos/src/commands.ts"
```

## 6. Describe its view

A view is a view object the runtime keeps and sends to the page: its `data` (only the runtime
writes it), its `fields` (what is typed into it) and its `actions` (its buttons, which run
commands as the person who pressed them). Its components are A2UI; the platform's page draws
them with shadcn/ui, so the fragment brings no UI code for them.

```ts src="fragments/org.statewalker.todos/src/views.ts"
```

The client half only names the view's tab and its icon:

```ts src="fragments/org.statewalker.todos/src/client.ts"
```

When a form, a list and buttons are not enough, a fragment draws its view with a React component
of its own, built from [`@statewalker/ui.view.shadcn`](/modules/core/ui.view.shadcn/), as
[`org.statewalker.build`](/modules/fragments/org.statewalker.build/) does for its Problems view. A
view with a member's data is opened per member, so each person sees only their own.

## 7. Put it together

`src/index.ts` is the fragment: its id, what it requires, its server half, and the contributions
it makes.

```ts src="fragments/org.statewalker.todos/src/index.ts"
```

## 8. Translate it

A fragment's other languages are its sidecar, `<id>.l10n`: a fragment of its own, with one JSON
file per language, shipped in the fragment's package as its `./l10n` entry (`src/l10n/`). An
application lists it from there, and a runtime installs and removes it on its own. The platform's
translated fragments ship German, French and Russian, as `org.statewalker.search` does:

```ts src="fragments/org.statewalker.search/src/l10n/index.ts"
```

Each file holds the keys the fragment's `t("…")` calls ask for, plus the keys the menus and
settings derive from its contributions (`menus.view.<command id>`). A test in the repository
checks that the three languages hold every key.

## 9. Document it

The README is also the fragment's page on this site. It follows
[the module template](https://github.com/statewalker/statewalker-platform/blob/main/docs/module-readme.md):
a paragraph saying what the fragment is for, then Provides, Requires, Use (with an example), Test
and Layer. Add its rows to [`docs/modules.md`](/modules/) (the fragments table, and the
sidecars table for `<id>.l10n`): a test fails on a fragment it does not name. `pnpm run docs` fills in the generated parts (the commands, views, settings, and which
modules it builds on) from the code, and `pnpm run map` updates the repository's map.

```sh
pnpm --filter @statewalker/fragment.todos test
pnpm --filter "@statewalker/fragment.todos..." run build && pnpm --filter @statewalker/fragment.todos typecheck
pnpm run lint:check && pnpm run format:check
pnpm run test:repo
```

## 10. Put it in an application

An application is a list of fragments, in a folder of `apps/`. Copy
[`apps/template`](/modules/apps/template/), list the fragment in `application.ts`, and open its
view at start with `layout`. Add it and its sidecar (`@statewalker/fragment.todos/l10n`, when
it has one) to `catalog.ts`, and its package to the application's `package.json` dependencies (`"workspace:^"`), then `pnpm install`.

```ts src="apps/template/application.ts"
```

`catalog.ts` names what its hosts can run: the application, its fragments and their translations.
A fragment the catalog has but the application does not list is offered: the runtime's owner
installs and removes it while the application runs.

```ts src="apps/template/catalog.ts"
```

## 11. Run it on every host

The application runs as one Worker on every host, and its scenario (`scripts/scenario.ts`) must
pass on each:

```sh
pnpm --filter "@statewalker/template.app^..." run build
cd apps/template
node scripts/run.ts node       # in this process
node scripts/run.ts workerd    # under workerd
node scripts/run.ts browser    # CellB in a headless Chromium tab
node scripts/run.ts screenshots
node scripts/run.ts serve node 8080   # its page, for you
```

`cellb`, `bun` and `cloudflare` run the same scenario on CellB in Node and Bun, and on the
Cloudflare configuration under `wrangler dev`.

## The same steps as agent skills

The repository's [`.claude/skills/`](https://github.com/statewalker/statewalker-platform/tree/main/.claude/skills)
holds these steps for an AI agent. Each one is a list of steps, and each step ends on a check the
agent can run:

| Skill | What the agent does |
| --- | --- |
| [`create-fragment`](https://github.com/statewalker/statewalker-platform/blob/main/.claude/skills/create-fragment/SKILL.md) | steps 1 to 9, and the test application ([`TESTING.md`](https://github.com/statewalker/statewalker-platform/blob/main/.claude/skills/create-fragment/TESTING.md)) |
| [`add-command`](https://github.com/statewalker/statewalker-platform/blob/main/.claude/skills/add-command/SKILL.md) | a command: its token, a failing test, its handler, its menu item and texts |
| [`add-view`](https://github.com/statewalker/statewalker-platform/blob/main/.claude/skills/add-view/SKILL.md) | a view per member, in A2UI or as a React component on shadcn/ui |
| [`add-adapter`](https://github.com/statewalker/statewalker-platform/blob/main/.claude/skills/add-adapter/SKILL.md) | a service other fragments use, or a new kind of storage |
| [`compose-app`](https://github.com/statewalker/statewalker-platform/blob/main/.claude/skills/compose-app/SKILL.md) | step 10: an application, and fragments added or removed while it runs |
| [`run-on-hosts`](https://github.com/statewalker/statewalker-platform/blob/main/.claude/skills/run-on-hosts/SKILL.md) | step 11, the screenshots, and a fragment's own host tests |

They were checked by giving a new agent only the skills and the repository: it built a bookmarks
fragment, put it in a copy of the template, and ran it on Node, workerd and in the browser
([the runs](https://github.com/statewalker/statewalker-platform/pull/422)).
