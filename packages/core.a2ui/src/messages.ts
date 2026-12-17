// A2UI 1.0 components, built on the server side (view types run in the app runtime) and drawn by
// the page. The builders are @statewalker/webrun-views' `ui` (statewalker/statewalker-root#806),
// whose ids are UAX #31 identifiers (`head.title` becomes `head_title`); these keep the platform's
// call shapes over it. Data binding is `{ "@path": "/pointer" }` (relative inside a list
// template). A Button's `action.event` comes back as an `action` frame on its surface: `act()`
// names an action of the surface's view object, with its context as the action's input.
// `button()` names a command by token instead, so the context it sends is checked against the
// command's argument type (each argument a literal of its type or a binding). Neither sends the
// object version (`base`): the platform's actions and commands do not check it.

import type { CommandToken } from "@statewalker/core.kernel";
import { ui } from "@statewalker/webrun-views";

export const CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export type {
  A2uiMessage,
  ActionMessage,
  Binding,
  Bound,
  ButtonVariant,
  Component,
} from "@statewalker/core.kernel";

import type { Bound, ButtonVariant, Component } from "@statewalker/core.kernel";

export { bind } from "@statewalker/webrun-views";

/** Text. A2UI 1.0's Text is `body` or `caption` only: `h1`…`h5` give a `Heading` (an app
 * component the page registers, core.workbench.view-shadcn/src/components.tsx). */
export const text = (
  id: string,
  value: Bound<string>,
  variant: "body" | "caption" | "h1" | "h2" | "h3" | "h4" | "h5" = "body",
): Component =>
  variant.startsWith("h")
    ? ui.component(id, "Heading", { text: value, level: Number(variant.slice(1)) })
    : ui.text(id, value, { variant });

export const column = (id: string, children: string[], extra: object = {}): Component =>
  ui.column(id, children, { ...extra });

export const row = (id: string, children: string[], extra: object = {}): Component =>
  ui.row(id, children, { align: "center", ...extra });

export const card = (id: string, child: string): Component => ui.card(id, child);

export const divider = (id: string): Component => ui.divider(id);

/** A list drawn from the data model: one `componentId` per item of the array at `path`, as a
 * Column with template children (the views catalog has no List). */
export const list = (id: string, componentId: string, path: string): Component =>
  ui.column(id, { componentId, path });

export const field = (
  id: string,
  label: Bound<string>,
  value: Bound<string>,
  variant = "shortText",
): Component => ui.component(id, "TextField", { label, value, variant });

/** A labelled button that runs `command` with `context`: each argument a literal or a binding. */
export const button = <A extends object>(
  id: string,
  label: Bound<string>,
  command: CommandToken<A, unknown>,
  context: { [K in keyof A]: Bound<A[K]> },
  variant: ButtonVariant = "default",
): Component[] => ui.button(id, label, command.id, { variant, context, base: false });

/** A button that runs an action of the view object whose surface it is on (src/views): its name
 * is the action's, its context the action's input. Every object has the action "close". */
export const act = (
  id: string,
  label: Bound<string>,
  action: string,
  context: Record<string, unknown> = {},
  variant: ButtonVariant = "default",
): Component[] => ui.button(id, label, action, { variant, context, base: false });

/** A row of a tree (an app component, core.workbench.view-shadcn/src/components.tsx): an indented label that runs an
 * action of the surface's view object, highlighted when `selected`. */
export const treeRow = (
  id: string,
  o: {
    label: Bound<string>;
    depth: Bound<number>;
    icon: Bound<string>;
    selected: Bound<boolean>;
    action: string;
    context: Record<string, unknown>;
  },
): Component =>
  ui.component(id, "TreeRow", {
    label: o.label,
    depth: o.depth,
    icon: o.icon,
    selected: o.selected,
    action: ui.action(o.action, o.context),
  });

/** An image from a URL (a data: URL here). */
export const image = (id: string, url: Bound<string>): Component => ui.image(id, url);
