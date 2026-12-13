// PROTOTYPE: A2UI 1.0 messages and components, built on the server side (view types run in the
// app runtime, src/views) and drawn by the page (web/a2ui-renderer.ts). Only the basic catalog:
// Text, Row, Column, List, Card, Divider, Button, TextField, Image. Data binding is
// `{ "@path": "/pointer" }` (relative inside a List template). A Button's `action.event` comes
// back as an `action` frame on its surface: `act()` names an action of the surface's view object,
// with its context as the action's input. `button()` names a command by token instead, so the
// context it sends is checked against the command's argument type (each argument a literal of its
// type or a binding).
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

/** A button that runs an action of the view object whose surface it is on (src/views): its name
 * is the action's, its context the action's input. Every object has the action "close". */
export const act = (
  id: string,
  label: Bound<string>,
  action: string,
  context: Record<string, unknown> = {},
  variant: Bound<string> = "default",
): Component[] => [
  {
    id,
    component: "Button",
    child: `${id}.label`,
    variant,
    action: { event: { name: action, context } },
  },
  text(`${id}.label`, label),
];

/** An image from a URL (a data: URL here): the basic catalog's Image. */
export const image = (id: string, url: Bound<string>): Component => ({
  id,
  component: "Image",
  url,
});
