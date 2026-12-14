// COPIED from statewalker-shared packages/shared-views/src/a2ui/form.ts at 9dc9573 (NOTES.md §13).
// How a view object renders as an A2UI surface: its view type's declared form, or the generic
// fallback form of an object with no declared type.

import type { JsonObject, ViewObject } from "../objects/view-object.ts";
import { escapeKey, pathParts, setPath } from "./paths.ts";
import {
  type A2uiComponent,
  bind,
  PROFILE_KEY,
  type SurfaceProfile,
  VERSION_PATH,
} from "./profile.ts";
import { ui } from "./ui.ts";

/** A view type's A2UI form, read by the server stub only. */
export interface A2uiForm<T extends ViewObject = ViewObject> {
  /** The surface's components; one has the id `root`. */
  components(object: T): A2uiComponent[];
  /** Data-model path → field name: the field's value is shown there, and only these paths are
   * writable (whole values). */
  fields: Readonly<Record<string, string>>;
  /** Read-only data for the components to bind to (beside the fields and `/meta`). */
  data?(object: T): JsonObject;
  /** A2UI event name → action name (by default an event runs the action of its name). */
  events?: Readonly<Record<string, string>>;
}

/** The surface's data model: the read-only data, each field at its path, the version at
 * `/meta/version`. */
export function surfaceDataModel<T extends ViewObject>(form: A2uiForm<T>, object: T): JsonObject {
  let model: JsonObject = structuredClone(form.data?.(object) ?? {});
  for (const [path, field] of Object.entries(form.fields)) {
    model = setPath(model, path, object.fields[field]?.value ?? null);
  }
  return setPath(model, VERSION_PATH, object.version);
}

/** The field a data-model path writes (only a field's own path, never one below it). */
export function fieldAt(form: A2uiForm, path: string): string | undefined {
  const normal = `/${pathParts(path).map(escapeKey).join("/")}`;
  return Object.hasOwn(form.fields, normal) ? form.fields[normal] : undefined;
}

/** The data-model path that shows a field, if the form shows it. */
export function pathOf(form: A2uiForm, field: string): string | undefined {
  return Object.entries(form.fields).find(([, name]) => name === field)?.[0];
}

/** The action an A2UI event runs: the form's `events` mapping when it declares one (and only the
 * events it lists), otherwise the object's action of the event's name. */
export function actionFor(form: A2uiForm, object: ViewObject, event: string): string | undefined {
  if (form.events) return Object.hasOwn(form.events, event) ? form.events[event] : undefined;
  return Object.hasOwn(object.actions, event) ? event : undefined;
}

/** `createSurface.metadata`: the profile with each writable path's policy (`writable`: whether
 * the subscriber may write a field; a field it may not is left out). */
export function surfaceMetadata<T extends ViewObject>(
  form: A2uiForm<T>,
  object: T,
  writable: (field: string) => boolean = () => true,
) {
  const policies: SurfaceProfile["policies"] = {};
  for (const [path, name] of Object.entries(form.fields)) {
    const field = object.fields[name];
    if (field && writable(name)) policies[path] = field.policy;
  }
  const profile: SurfaceProfile = { policies, versionPath: VERSION_PATH };
  return { extensions: { [PROFILE_KEY]: profile } };
}

/**
 * `components` with every component bound to one of `paths` (one of its own properties is the
 * binding `{ "@path": <path> }`) marked read-only: `metadata.extensions.sw_views.readOnly: true`.
 * A2UI 1.0's basic catalog has no read-only or disabled flag (its components are strict), so the
 * mark rides in the extension point every component has; renderers show such a component
 * disabled. The components are copied, never changed.
 */
export function markReadOnly(components: A2uiComponent[], paths: ReadonlySet<string>) {
  if (!paths.size) return components;
  const normal = (path: string) => `/${pathParts(path).map(escapeKey).join("/")}`;
  const bound = (value: unknown) =>
    !!value &&
    typeof value === "object" &&
    typeof (value as { "@path"?: unknown })["@path"] === "string" &&
    paths.has(normal((value as { "@path": string })["@path"]));
  return components.map((component) => {
    if (!Object.values(component).some(bound)) return component;
    const metadata = (component.metadata ?? {}) as { extensions?: Record<string, unknown> };
    const extensions = metadata.extensions ?? {};
    const own = (extensions[PROFILE_KEY] ?? {}) as Record<string, unknown>;
    return {
      ...component,
      metadata: {
        ...metadata,
        extensions: { ...extensions, [PROFILE_KEY]: { ...own, readOnly: true } },
      },
    };
  });
}

/** The generic form of an object whose type declares none: its title, its data as captions, a
 * TextField per field at `/fields/<name>` (escaped as a JSON Pointer segment), a Button per
 * action. Usable, but poor for people and agents alike: every view type should declare its own. */
export function genericFormFor(object: ViewObject): A2uiForm {
  const fieldNames = Object.keys(object.fields);
  return {
    fields: Object.fromEntries(fieldNames.map((name) => [`/fields/${escapeKey(name)}`, name])),
    data: (o) => ({ data: o.data }),
    components(o) {
      const ids = uniqueIds();
      const out: A2uiComponent[] = [];
      const children: string[] = [];
      if (o.title) {
        children.push(ids("title"));
        out.push(ui.text("title", `## ${o.title}`));
      }
      for (const key of Object.keys(o.data)) {
        if (!key) continue; // no path names an empty key apart from its parent
        const id = ids(`data_${key}`);
        children.push(id);
        out.push(ui.text(id, bind(`/data/${escapeKey(key)}`), { variant: "caption" }));
      }
      for (const [name, field] of Object.entries(o.fields)) {
        const id = ids(`field_${name}`);
        children.push(id);
        out.push(
          ui.textField(id, `/fields/${escapeKey(name)}`, field.label, field.schema, {
            required: field.required,
          }),
        );
      }
      const buttons: string[] = [];
      for (const action of Object.values(o.actions)) {
        const id = ids(`action_${action.name}`);
        buttons.push(id);
        out.push(...ui.button(id, action.label, action.name));
      }
      if (buttons.length) {
        children.push(ids("actions"));
        out.push(ui.row("actions", buttons));
      }
      return [ui.card("root", "body"), ui.column("body", children), ...out];
    },
  };
}

/** Safe ids, made unique within one form (`a-b` and `a_b` would both become `a_b`). */
function uniqueIds() {
  const used = new Set(["root", "body"]);
  return (raw: string) => {
    const base = ui.id(raw);
    let id = base;
    for (let n = 2; used.has(id) || used.has(`${id}Label`); n++) id = `${base}_${n}`;
    used.add(id);
    used.add(`${id}Label`);
    return id;
  };
}
