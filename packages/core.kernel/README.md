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
