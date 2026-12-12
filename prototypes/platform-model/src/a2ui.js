// PROTOTYPE: A2UI 1.0 messages, built on the server side (commands and "editor" views run in the
// app runtime) and drawn by the page (web/a2ui.js). Only the basic catalog: Text, Row, Column,
// List, Card, Divider, Button, TextField. Data binding is `{ "@path": "/pointer" }` (relative
// inside a List template); a Button's `action.event` comes back as an `action` message whose
// `name` is a command id and whose `context` is that command's arguments (runtime.action).
//
// Sources: the A2UI 1.0 basic catalog and examples (@a2ui/web_core 0.15.0,
// src/v1_0/schemas/catalogs/basic/); statewalker-platform fragments/system.a2ui (the platform's
// renderer on web_core, with defineComponent and command routing). Simplified: no validation
// against the catalog, no catalog extensions, no policy for agents' surfaces (only the server
// sends surfaces here).

export const CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

const msg = (body) => ({ version: "1.0", ...body });

/** Replace (or create) a surface: its components and its data model. */
export const surface = (surfaceId, components, value = {}) => [
  msg({ deleteSurface: { surfaceId } }),
  msg({ createSurface: { surfaceId, catalogId: CATALOG } }),
  msg({ updateComponents: { surfaceId, components: components.flat() } }),
  msg({ updateDataModel: { surfaceId, value } }),
];

export const data = (surfaceId, path, value) =>
  msg({ updateDataModel: { surfaceId, path, value } });

export const bind = (path) => ({ "@path": path });

export const text = (id, value, variant = "body") => ({
  id,
  component: "Text",
  text: value,
  variant,
});
export const column = (id, children, extra = {}) => ({
  id,
  component: "Column",
  children,
  ...extra,
});
export const row = (id, children, extra = {}) => ({
  id,
  component: "Row",
  children,
  align: "center",
  ...extra,
});
export const card = (id, child) => ({ id, component: "Card", child });
export const divider = (id) => ({ id, component: "Divider" });
/** A list drawn from the data model: one `componentId` per item of the array at `path`. */
export const list = (id, componentId, path) => ({
  id,
  component: "List",
  children: { componentId, path },
});
export const field = (id, label, value, variant = "shortText") => ({
  id,
  component: "TextField",
  label,
  value,
  variant,
});

/** A labelled button that runs `command` with `context` (literals or bindings). */
export const button = (id, label, command, context = {}, variant = "default") => [
  {
    id,
    component: "Button",
    child: `${id}.label`,
    variant,
    action: { event: { name: command, context } },
  },
  text(`${id}.label`, label),
];
