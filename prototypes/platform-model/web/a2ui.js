// PROTOTYPE: an A2UI 1.0 renderer in plain DOM, for the basic components the fragments send
// (src/a2ui.js): Text, Row, Column, List, Card, Divider, Button, TextField. No dependencies.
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
// (runtime.clientModules) and each one defines its components (app/pdf.client.js: PdfViewer).

const pointer = (path) => path.split("/").filter(Boolean);

function getAt(data, path) {
  let v = data;
  for (const k of pointer(path)) v = v?.[k];
  return v;
}

function setAt(data, path, value) {
  const keys = pointer(path);
  if (!keys.length) return value;
  let o = data;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys.at(-1)] = value;
  return data;
}

const absolute = (path, scope) => (path.startsWith("/") ? path : `${scope}/${path}`);
const isBinding = (v) => v && typeof v === "object" && "@path" in v;

export function createRenderer({ slots = {}, fallback, onAction, context = {} }) {
  const surfaces = new Map();
  // Components fragments add to the catalog (their client halves): name -> render(props, context),
  // which returns an element. `context` is what the page lends them (its runtime API).
  const extensions = new Map();
  const define = (name, render) => extensions.set(name, render);

  function process(messages) {
    const touched = new Set();
    for (const m of messages) {
      if (m.deleteSurface) {
        surfaces.get(m.deleteSurface.surfaceId)?.el.replaceChildren();
        surfaces.delete(m.deleteSurface.surfaceId);
      } else if (m.createSurface) {
        const { surfaceId } = m.createSurface;
        const el = slots[surfaceId] ?? fallback.appendChild(document.createElement("section"));
        surfaces.set(surfaceId, { id: surfaceId, el, components: new Map(), data: {} });
        touched.add(surfaceId);
      } else if (m.updateComponents) {
        const s = surfaces.get(m.updateComponents.surfaceId);
        for (const c of m.updateComponents.components) s?.components.set(c.id, c);
        touched.add(m.updateComponents.surfaceId);
      } else if (m.updateDataModel) {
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
    for (const id of touched) if (surfaces.has(id)) draw(surfaces.get(id));
  }

  function draw(s) {
    s.el.replaceChildren(s.components.has("root") ? node(s, "root", "") : "");
  }

  function node(s, id, scope) {
    const c = s.components.get(id);
    if (!c)
      return Object.assign(document.createElement("span"), { textContent: `[missing ${id}]` });
    const value = (v) => (isBinding(v) ? getAt(s.data, absolute(v["@path"], scope)) : v);
    const children = (list) => {
      if (Array.isArray(list)) return list.map((child) => node(s, child, scope));
      const at = absolute(list.path, scope);
      return (getAt(s.data, at) ?? []).map((_, i) => node(s, list.componentId, `${at}/${i}`));
    };
    const el = (tag, cls, kids = []) => {
      const e = document.createElement(tag);
      e.className = `a2ui-${cls}`;
      e.dataset.id = id;
      e.append(...kids);
      return e;
    };

    switch (c.component) {
      case "Text": {
        const tag = /^h[1-5]$/.test(c.variant)
          ? c.variant
          : c.variant === "caption"
            ? "small"
            : "div";
        const e = el(tag, "text");
        e.textContent = String(value(c.text) ?? "");
        return e;
      }
      case "Column":
      case "Row":
      case "List":
        return el("div", `${c.component.toLowerCase()} ${c.direction ?? ""}`, children(c.children));
      case "Card":
        return el("div", "card", [node(s, c.child, scope)]);
      case "Divider":
        return el("hr", "divider");
      case "Button": {
        const e = el("button", `button ${c.variant ?? ""}`, [node(s, c.child, scope)]);
        e.onclick = () => {
          const { name, context = {} } = c.action.event;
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
        const input = document.createElement(c.variant === "longText" ? "textarea" : "input");
        input.value = value(c.value) ?? "";
        if (c.variant === "obscured") input.type = "password";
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
      default:
        if (extensions.has(c.component)) {
          const props = Object.fromEntries(
            Object.entries(c)
              .filter(([k]) => k !== "id" && k !== "component")
              .map(([k, v]) => [k, value(v)]),
          );
          return el("div", "extension", [extensions.get(c.component)(props, context)]);
        }
        return Object.assign(el("span", "unsupported"), {
          textContent: `[${c.component} is not in this catalog]`,
        });
    }
  }

  return { process, surfaces, define };
}
