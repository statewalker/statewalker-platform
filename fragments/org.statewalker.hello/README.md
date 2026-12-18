# @statewalker/fragment.hello

The fragment `org.statewalker.hello`: the template's fragment, to copy. A Hello view greets the name typed, a `greet` command (for people, agents and MCP) answers with the greeting setting and counts, and its server half keeps the count in the fragment's instance.

## Provides

- Commands, `org.statewalker.hello/<local>`: `greet` (`{ name }`, 1 to 100 characters: `{ message, count }`) and `greetings` (`{ count, last }`), both exposed to agents and MCP; `show` (the Hello view).
- The view object `hello` (one per runtime), of the view type `org.statewalker.hello/hello`: a name field, Greet, the greeting and the count.
- The settings group `org.statewalker.hello/hello` and the setting `org.statewalker.hello/greeting` ("Hello" by default).
- The menu item View › Hello.
- A server half (`server.ts`, one per app runtime): the count and the last name, which survive its sleep.
- A client half (`./client`, `src/client.ts`, statewalker-platform#342): names the Hello view's tab by the view's title, with the `info` icon.
- Texts: English inline. Languages are a sidecar package, `org.statewalker.hello.l10n`, as `org.statewalker.notes.l10n` is for notes.

## Requires

- `@statewalker/system.l10n` (`L10n`), and the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel` (with `./a2ui`).

## Use

The template application (`apps/template`) includes it. To start a fragment, copy this folder to `fragments/<your id>`, rename the package (`@statewalker/fragment.<name>`) and `ID` in `src/api.ts`, and add it to an application's catalog.

## Test

`tests/contract.test.ts`: the fragment and its api, commands under the fragment, what agents reach. `tests/app.test.ts`: its commands and its view on a test application of its own (greet and its setting, the count across a sleep, the Hello view, what agents and MCP reach, a stranger refused). `tests/client.test.ts`: its client half names the view's tab. In the template application: `apps/template/tests/hello.test.ts` and its scenario on every host. `pnpm test`.
