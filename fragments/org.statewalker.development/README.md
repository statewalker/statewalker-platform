# @statewalker/fragment.development

A workspace for making software: a project's code with its history, builds, tests, running page, scripts and deployments, the assistant beside it, and what runs. Installed into a workspace, it is the perspective **Development**, which each person may choose.

## Provides

<!-- provides:begin (pnpm run docs) -->
Nothing it contributes is read from its definition.
<!-- provides:end -->

- It has no code of its own: it says which views stand together, in which place and in which order. A view whose fragment does not run is left out, and a place left with none is not shown.
- Choosing it changes what is in sight and nothing else. The open files, the project, the settings and the rights stay, and every other view is found under All Views.
- A fragment installed later finds its place by the tags of the command that shows its view, in the places that take them.

## Requires

- When it is installed, the explorer, git, the builders, the tests, the preview, the scripts, the deployments and the chats: its `package.json` names them under `statewalker.requires`.
- `@statewalker/core.sdk` for the names and icons of the standard places.

## Use

```ts
import { type Application, newCatalog } from "@statewalker/core.sdk";
import development from "@statewalker/fragment.development";
import { ID } from "@statewalker/fragment.development/api";

const app: Application = { id: "org.example.app", version: "1.0.0", fragments: [...others, ID] };
newCatalog([app], [...fragments, development]);
```

The page then has a switch between the application's own places and those of Development.

## Test

- `tests/places.test.ts`: it is a perspective with its own name, its first place opens the files, and it asks for the fragments its places open first.
- The repository's `tests/declaration-rules.test.ts` checks that every command its places name exists.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
