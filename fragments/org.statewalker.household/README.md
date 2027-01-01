# @statewalker/fragment.household

A workspace for a home: its papers and photos, its notes and to-dos, questions about them, and the people it is shared with. Installed into a workspace, it is the perspective **Household**, which each person may choose: git, scripts and processes are out of sight there, and a click away.

## Provides

<!-- provides:begin (pnpm run docs) -->
Nothing it contributes is read from its definition.
<!-- provides:end -->

- It has no code of its own: it says which views stand together, in which place and in which order. A view whose fragment does not run is left out, and a place left with none is not shown.
- Choosing it changes what is in sight and nothing else. The open files, the project, the settings and the rights stay, and every other view is found under All Views.
- A fragment installed later finds its place by the tags of the command that shows its view, in the places that take them.

## Requires

- When it is installed, the explorer, the notes, the to-dos, the search, the chats and the team, with the editors and viewers of a home's papers: its `package.json` names them under `statewalker.requires`.
- `@statewalker/core.sdk` for the names and icons of the standard places.

## Use

```ts
import { type Application, newCatalog } from "@statewalker/core.sdk";
import household from "@statewalker/fragment.household";
import { ID } from "@statewalker/fragment.household/api";

const app: Application = { id: "org.example.app", version: "1.0.0", fragments: [...others, ID] };
newCatalog([app], [...fragments, household]);
```

The page then has a switch between the application's own places and those of Household.

## Test

- `tests/places.test.ts`: it is a perspective with its own name, its first place opens the files, and it asks for the fragments its places open first.
- The repository's `tests/declaration-rules.test.ts` checks that every command its places name exists.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
