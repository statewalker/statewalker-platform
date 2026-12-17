# @statewalker/fragment.hello

The fragment `org.statewalker.hello`: the template's fragment, to copy. A Hello view greets the name typed, a `greet` command (for people, agents and MCP) answers with the greeting setting and counts, and its server half keeps the count in the fragment's instance.

## Provides

- Commands, `org.statewalker.hello/<local>`: `greet` (`{ name }`, 1 to 100 characters: `{ message, count }`) and `greetings` (`{ count, last }`), both exposed to agents and MCP; `show` (the Hello view).
- The view object `hello` (one per runtime), of the view type `org.statewalker.hello/hello`: a name field, Greet, the greeting and the count.
- The settings group `org.statewalker.hello/hello` and the setting `org.statewalker.hello/greeting` ("Hello" by default).
- The menu item View › Hello.
- A server half (`server.ts`, one per app runtime): the count and the last name, which survive its sleep.
- Texts: English inline. A language is a sidecar package, `org.statewalker.hello.l10n-<locale>`, as `org.statewalker.notes.l10n-fr` is for notes.

## Requires

- `@statewalker/system.l10n` (`L10n`), and the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel`, `@statewalker/core.a2ui`.

## Use

The template application (`apps/template`) includes it. To start a fragment, copy this folder to `fragments/<your id>`, rename the package (`@statewalker/fragment.<name>`) and `ID` in `src/api.ts`, and add it to an application's catalog.

## Test

`tests/contract.test.ts`: the fragment and its api, commands under the fragment, what agents reach. The fragment runs in `apps/template/tests/hello.test.ts`. `pnpm test`.
