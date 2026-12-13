// PROTOTYPE: A2UI 1.0 messages, built on the server side (commands and "editor" views run in the
// app runtime) and drawn by the page (web/a2ui-renderer.ts). Only the basic catalog: Text, Row,
// Column, List, Card, Divider, Button, TextField. Data binding is `{ "@path": "/pointer" }`
// (relative inside a List template); a Button's `action.event` comes back as an `action` message
// whose `name` is a command id and whose `context` is that command's arguments (runtime.action).
// `button()` takes the command's token, so the context it sends is checked against the command's
// argument type: each argument is a literal of its type or a binding.
//
// Sources: the A2UI 1.0 basic catalog and examples (@a2ui/web_core 0.15.0,
// src/v1_0/schemas/catalogs/basic/); statewalker-platform fragments/system.a2ui (the platform's
// renderer on web_core, with defineComponent and command routing). Simplified: no validation
// against the catalog, no catalog extensions, no policy for agents' surfaces.

import type { CommandToken } from "../model/tokens.ts";

export const CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export interface Binding {
  "@path": string;
}

export type Bound<T> = T | Binding;

export interface Component {
  id: string;
  component: string;
  [prop: string]: unknown;
}

export type A2uiMessage = { version: "1.0" } & (
  | { deleteSurface: { surfaceId: string } }
  | { createSurface: { surfaceId: string; catalogId: string } }
  | { updateComponents: { surfaceId: string; components: Component[] } }
  | { updateDataModel: { surfaceId: string; path?: string; value: unknown } }
);

/** What the page sends when a Button is pressed. */
export interface ActionMessage {
  version: "1.0";
  action: {
    name: string;
    surfaceId: string;
    sourceComponentId: string;
    timestamp: string;
    context: Record<string, unknown>;
  };
}

/** Replace (or create) a surface: its components and its data model. */
export const surface = (
  surfaceId: string,
  components: (Component | Component[])[],
  value: unknown = {},
): A2uiMessage[] => [
  { version: "1.0", deleteSurface: { surfaceId } },
  { version: "1.0", createSurface: { surfaceId, catalogId: CATALOG } },
  { version: "1.0", updateComponents: { surfaceId, components: components.flat() } },
  { version: "1.0", updateDataModel: { surfaceId, value } },
];

export const data = (surfaceId: string, path: string, value: unknown): A2uiMessage => ({
  version: "1.0",
  updateDataModel: { surfaceId, path, value },
});

export const bind = (path: string): Binding => ({ "@path": path });

export const text = (id: string, value: Bound<string>, variant = "body"): Component => ({
  id,
  component: "Text",
  text: value,
  variant,
});

export const column = (id: string, children: string[], extra: object = {}): Component => ({
  id,
  component: "Column",
  children,
  ...extra,
});

export const row = (id: string, children: string[], extra: object = {}): Component => ({
  id,
  component: "Row",
  children,
  align: "center",
  ...extra,
});

export const card = (id: string, child: string): Component => ({ id, component: "Card", child });

export const divider = (id: string): Component => ({ id, component: "Divider" });

/** A list drawn from the data model: one `componentId` per item of the array at `path`. */
export const list = (id: string, componentId: string, path: string): Component => ({
  id,
  component: "List",
  children: { componentId, path },
});

export const field = (
  id: string,
  label: string,
  value: Bound<string>,
  variant = "shortText",
): Component => ({ id, component: "TextField", label, value, variant });

/** A labelled button that runs `command` with `context`: each argument a literal or a binding. */
export const button = <A extends object>(
  id: string,
  label: Bound<string>,
  command: CommandToken<A, unknown>,
  context: { [K in keyof A]: Bound<A[K]> },
  variant = "default",
): Component[] => [
  {
    id,
    component: "Button",
    child: `${id}.label`,
    variant,
    action: { event: { name: command.id, context } },
  },
  text(`${id}.label`, label),
];
