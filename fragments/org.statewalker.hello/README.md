# @statewalker/fragment.hello

The fragment `org.statewalker.hello`: the template application's one fragment, which greets and counts the greetings (statewalker/statewalker-root#846).

## Provides

- Commands `org.statewalker.hello/greet` (a name, the world when absent; refuses an empty name or one longer than 100 characters) and `/greetings` (the count and the last one), both exposed to agents and MCP; `/show` (opens the Hello view; in the View menu).
- The view object `hello` (one per runtime), of the view type `org.statewalker.hello/hello`: a name field, Greet, the message and the count; it reloads after every greeting, from anywhere.
- A server half (`src/server.ts`, one per app runtime): the greetings, which survive its sleep.
- A client half (`src/client.ts`): the Hello view's tab for the page.
- Texts: English inline, French in the sidecar `org.statewalker.hello.l10n-fr`.

## Requires

`system.l10n` (its texts) and the runtime's `Views`.

## Use

Add `org.statewalker.hello` to an application's `fragments`, as `apps/platform-model/apps/template.ts` does.

## Test

`pnpm test` here (its contract and client half); `apps/platform-model/test/template.test.ts` runs it in the template application.
