// The A2UI 1.0 message and component types the platform names (a view type's components, a
// command's reply), taken from @statewalker/webrun-views (statewalker/statewalker-root#806). Their
// one home: core.kernel held them until statewalker/statewalker-root#836.

import type {
  A2uiComponent,
  ActionFrame,
  DataBinding,
  ServerFrame,
} from "@statewalker/webrun-views";

export type { Bound, ButtonVariant } from "@statewalker/webrun-views";

/** A value bound to a data-model path: `{ "@path": "/pointer" }`. */
export type Binding = DataBinding;

/** One A2UI component: its id, its type, its properties. */
export type Component = A2uiComponent;

/** What the runtime sends a client about a surface. */
export type A2uiMessage = ServerFrame;

/** What the page sends when a Button is pressed. */
export type ActionMessage = ActionFrame;
