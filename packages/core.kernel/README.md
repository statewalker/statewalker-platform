# @statewalker/core.kernel

The platform's model, split out of `apps/platform-model/src/model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S2): the
fragment format and its checks (`defineFragment`, `command`, `provide`, `checkKeys`), typed tokens
and keys (`commandToken`, `adapterToken`, `toolName`), the registry of contributions, the
workspace of projects and resources, the catalog and the app runtime's API. It imports nothing of
the runtime, the hosts or React.

```ts
import { commandToken, defineFragment, command } from "@statewalker/core.kernel";
import type { View, ViewType } from "@statewalker/core.kernel/views";
```

`views` is its own entry: its `View` is a view object, the main entry's `View` an adapter that
opens.

A client attaches to an app runtime with `attachWorkspace(snapshot, link, halves)`
([statewalker-root#739](https://github.com/statewalker/statewalker-root/issues/739)): its own
`Workspace` from the runtime's `AttachSnapshot` (`snapshotOf` on the runtime's side), the same
tokens, adapters from the fragments' client halves (local, or over the runtime's commands with
`proxyCommand`), and `apply(event)` for each `RuntimeEvent` the runtime pushes.
