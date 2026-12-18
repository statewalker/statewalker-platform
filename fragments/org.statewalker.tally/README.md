# @statewalker/fragment.tally

The fragment `org.statewalker.tally`: a count its server half keeps, with a view showing it, +1 and Reset (the assistant application, statewalker-root#847).

## Provides

- Commands, `org.statewalker.tally/<local>`: `increment`, `reset`, `count` (each answers `{ count }`), `show` (the Tally view). None is exposed to agents.
- The view object `tally` (one per runtime), of the view type `org.statewalker.tally/tally`: the count, +1 and Reset.
- The menu item View › Tally.
- A server half (`server.ts`, one per app runtime): the count, which survives its sleep. On the old line its server half sent its own surface; on the platform every view is the runtime's, drawn from its data.
- A client half (`./client`, `src/client.ts`, statewalker-platform#342): names the Tally view's tab in the platform's page by the view's title, with the `check` icon.
- Texts: English inline.

## Requires

- `@statewalker/system.l10n` (`L10n`) and the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel` (with `./a2ui`).

## Use

The assistant application (`apps/assistant/application.ts`) includes it.

## Test

`tests/contract.test.ts`: the fragment and its api. `tests/app.test.ts`, on its own test application (the fragment and system.l10n): increment, count across a sleep and reset through its commands; the view's +1; no agent tool. The tally runs in `apps/assistant/tests/assistant.test.ts`. `pnpm test`.
