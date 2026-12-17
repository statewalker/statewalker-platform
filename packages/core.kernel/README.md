# @statewalker/core.kernel

The platform's model: the fragment format and its checks, typed tokens and keys, the registry of contributions, the workspace of projects and resources, the catalog and the app runtime's API. It imports nothing of the runtime, the hosts or React.

## Provides

- `.`: the fragment format (`defineFragment`, `defineSidecar`, `defineServer`, `command`, `provide`, `menu`, `setting`, `settingsGroup`, `messages`, `viewType`) and its checks (`checkKeys`, `checkRequires`, `providedIds`).
- `.`: typed tokens (`commandToken`, `adapterToken`, `viewToken`) and keys (`splitKey`, `ownsKey`, `toolName`, `commandOfTool`).
- `.`: the `Registry` of contributions, the `Workspace` with its `Project`, `Resource` and `ResourceView`, URIs (`parseUri`, `parentUri`, `childUri`, `mimeOfName`), JSON Schema `validate`, `toBase64` / `fromBase64`.
- `.`: the catalog (`newCatalog`, `applicationOf`, `compareVersions`) and the app runtime's API tokens (`Settings`, `Vault`, `Content`, `Views`, `Access`, `PageFiles`).
- `.`: a client's attach to an app runtime: `attachWorkspace(snapshot, link, halves)`, `snapshotOf` (the runtime's side), `proxyCommand`, `isRuntimeEvent`.
- `./views`: the view object types `View`, `ViewType`, `ActionContext`, `ViewRef`. It is its own entry because its `View` (a view object) is not the main entry's `View` (an adapter that opens).

## Requires

- `@statewalker/webrun-files` (the `FilesApi` type behind projects' storage).
- `@statewalker/webrun-views` (the declarative view types `./views` builds on).
- Any JavaScript runtime: no host API.

## Use

```ts
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import type { View, ViewType } from "@statewalker/core.kernel/views";
```

A fragment declares its tokens in its `api.ts` and its contributions with `defineFragment`. A client attaches with `attachWorkspace`: its own `Workspace` from the runtime's `AttachSnapshot`, the same tokens, adapters from the fragments' client halves (local, or over the runtime's commands with `proxyCommand`), and `apply(event)` for each `RuntimeEvent` the runtime pushes.

## Test

`tests/model.test.ts` (adapter lookup, memo, URI forms), `tests/resource-views.test.ts` (view providers, chains, caching), `tests/client.test.ts` (snapshots and attach), `tests/keys.test.ts`, `tests/mime.test.ts`, and `tests/boundaries.test.ts` (it imports only its declared dependencies). `pnpm test`.
