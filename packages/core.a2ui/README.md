# @statewalker/core.a2ui

A2UI for the platform, split out of `apps/platform-model/src/a2ui`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S4):

- **messages**: what a fragment builds its surfaces with: `text`, `row`, `column`, `field`,
  `button`, bindings to its view object's fields and actions (`bind`, `act`) and to commands;
- **views**: shared view types, such as the editor every editing fragment opens;
- **client**: the contract of a fragment's client half: the context the page gives it (`run`,
  resources' bytes), its components and their instances.

```ts
import { button, column, text } from "@statewalker/core.a2ui";
```

It depends on `@statewalker/core.kernel` only; it renders nothing.
