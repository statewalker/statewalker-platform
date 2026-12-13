// PROTOTYPE: an A2UI 1.0 renderer in plain DOM, for the basic components the fragments send
// (src/a2ui/messages.ts): Text, Row, Column, List, Card, Divider, Button, TextField. No dependencies.
//
// Surfaces arrive as messages (createSurface, updateComponents, updateDataModel, deleteSurface);
// each surface draws into its own element (`slots[surfaceId]`, else the fallback container).
// Bindings `{ "@path": "/a/b" }` read the surface's data model; a relative path ("name") reads the
// List item it is drawn for. A TextField writes the user's input back to its bound path, without
// a redraw; a Button resolves its `action.event.context` and hands an A2UI `action` message to
// `onAction`, whose reply (more messages) the caller feeds back to `process`.
//
// Source: statewalker-platform fragments/system.a2ui (client/basic-renderers.tsx, surface-view.tsx:
// the React renderer over @a2ui/web_core). Simplified: no validation (the platform validates
// strictly against the catalog), no functions (`@call`), redraw per update. Catalog extensions are
// `define(name, render)`: the page loads the client halves of the runtime's fragments
// (runtime.clientModules) and each one defines its components (fragments/pdf/client.ts: PdfViewer).

import type { ClientContext, ClientRenderer, ComponentRender } from "../src/a2ui/client.ts";
import type { A2uiMessage, ActionMessage, Binding, Component } from "../src/a2ui/messages.ts";

// biome-ignore lint/suspicious/noExplicitAny: the data model is whatever JSON the surface holds
type Data = any;

interface Surface {
  id: string;
  el: Element;
  components: Map<string, Component>;
  data: Data;
}

const pointer = (path: string) => path.split("/").filter(Boolean);

function getAt(data: Data, path: string): Data {
  let v = data;
  for (const k of pointer(path)) v = v?.[k];
  return v;
}

function setAt(data: Data, path: string, value: unknown): Data {
  const keys = pointer(path);
  if (!keys.length) return value;
  let o = data;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys[keys.length - 1]] = value;
  return data;
}

const absolute = (path: string, scope: string) =>
  path.startsWith("/") ? path : `${scope}/${path}`;
const isBinding = (v: unknown): v is Binding => !!v && typeof v === "object" && "@path" in v;

export interface RendererOptions {
  slots?: Record<string, Element>;
  fallback: Element;
  onAction: (message: ActionMessage) => void;
  context: ClientContext;
}

export function createRenderer({ slots = {}, fallback, onAction, context }: RendererOptions) {
  const surfaces = new Map<string, Surface>();
  // Components fragments add to the catalog (their client halves): name -> render(props, context),
  // which returns an element. `context` is what the page lends them (its runtime API).
  const extensions = new Map<string, ComponentRender<Record<string, unknown>>>();
  const define: ClientRenderer["define"] = (name, render) => extensions.set(name, render);

  function process(messages: A2uiMessage[]) {
    const touched = new Set<string>();
    for (const m of messages) {
      if ("deleteSurface" in m) {
        surfaces.get(m.deleteSurface.surfaceId)?.el.replaceChildren();
        surfaces.delete(m.deleteSurface.surfaceId);
      } else if ("createSurface" in m) {
        const { surfaceId } = m.createSurface;
        const el = slots[surfaceId] ?? fallback.appendChild(document.createElement("section"));
        surfaces.set(surfaceId, { id: surfaceId, el, components: new Map(), data: {} });
        touched.add(surfaceId);
      } else if ("updateComponents" in m) {
        const s = surfaces.get(m.updateComponents.surfaceId);
        for (const c of m.updateComponents.components) s?.components.set(c.id, c);
        touched.add(m.updateComponents.surfaceId);
      } else if ("updateDataModel" in m) {
        const s = surfaces.get(m.updateDataModel.surfaceId);
        if (s)
          s.data = setAt(
            s.data,
            m.updateDataModel.path ?? "/",
            structuredClone(m.updateDataModel.value),
          );
        touched.add(m.updateDataModel.surfaceId);
      }
    }
    for (const id of touched) {
      const s = surfaces.get(id);
      if (s) draw(s);
    }
  }

  function draw(s: Surface) {
    s.el.replaceChildren(s.components.has("root") ? node(s, "root", "") : "");
  }

  function node(s: Surface, id: string, scope: string): HTMLElement {
    const c = s.components.get(id);
    if (!c)
      return Object.assign(document.createElement("span"), { textContent: `[missing ${id}]` });
    const value = (v: unknown): Data =>
      isBinding(v) ? getAt(s.data, absolute(v["@path"], scope)) : v;
    const children = (list: Data): HTMLElement[] => {
      if (Array.isArray(list)) return list.map((child: string) => node(s, child, scope));
      const at = absolute(list.path, scope);
      return (getAt(s.data, at) ?? []).map((_: unknown, i: number) =>
        node(s, list.componentId, `${at}/${i}`),
      );
    };
    const el = (tag: string, cls: string, kids: (Node | string)[] = []) => {
      const e = document.createElement(tag);
      e.className = `a2ui-${cls}`;
      e.dataset.id = id;
      e.append(...kids);
      return e;
    };

    switch (c.component) {
      case "Text": {
        const variant = String(c.variant ?? "");
        const tag = /^h[1-5]$/.test(variant) ? variant : variant === "caption" ? "small" : "div";
        const e = el(tag, "text");
        e.textContent = String(value(c.text) ?? "");
        return e;
      }
      case "Column":
      case "Row":
      case "List":
        return el("div", `${c.component.toLowerCase()} ${c.direction ?? ""}`, children(c.children));
      case "Card":
        return el("div", "card", [node(s, String(c.child), scope)]);
      case "Divider":
        return el("hr", "divider");
      case "Button": {
        const e = el("button", `button ${c.variant ?? ""}`, [node(s, String(c.child), scope)]);
        e.onclick = () => {
          const { name, context = {} } = (c.action as Data).event as {
            name: string;
            context?: Record<string, unknown>;
          };
          onAction({
            version: "1.0",
            action: {
              name,
              surfaceId: s.id,
              sourceComponentId: id,
              timestamp: new Date().toISOString(),
              context: Object.fromEntries(Object.entries(context).map(([k, v]) => [k, value(v)])),
            },
          });
        };
        return e;
      }
      case "TextField": {
        const input =
          c.variant === "longText"
            ? document.createElement("textarea")
            : document.createElement("input");
        input.value = value(c.value) ?? "";
        if (c.variant === "obscured" && input instanceof HTMLInputElement) input.type = "password";
        if (isBinding(c.value)) {
          const at = absolute(c.value["@path"], scope);
          input.oninput = () => setAt(s.data, at, input.value);
        }
        const label = el("label", "textfield", [
          Object.assign(document.createElement("span"), { textContent: value(c.label) ?? "" }),
          input,
        ]);
        return label;
      }
      default: {
        const render = extensions.get(c.component);
        if (render) {
          const props = Object.fromEntries(
            Object.entries(c)
              .filter(([k]) => k !== "id" && k !== "component")
              .map(([k, v]) => [k, value(v)]),
          );
          return el("div", "extension", [render(props, context)]);
        }
        return Object.assign(el("span", "unsupported"), {
          textContent: `[${c.component} is not in this catalog]`,
        });
      }
    }
  }

  return { process, surfaces, define };
}
