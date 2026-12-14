// COPIED from statewalker-shared packages/shared-views/src/objects/view-object.ts at 9dc9573 (NOTES.md §13).
import { BaseClass } from "@statewalker/shared-baseclass";
import type { FieldSchema } from "./schema.ts";

/** A plain JSON object. */
export type JsonObject = Record<string, unknown>;

/**
 * How a field settles concurrent writes (the hub enforces it):
 * - `draft`: the last writer wins, nothing checked until a submit;
 * - `versioned`: the first write against the version its writer saw wins;
 * - `continuous`: one atomic value written often (a map's center and zoom), the last writer wins.
 */
export type FieldPolicy = "draft" | "versioned" | "continuous";

/** A value of a view object that subscribers may write. */
export class Field extends BaseClass {
  name = "";
  label = "";
  schema: FieldSchema = {};
  policy: FieldPolicy = "draft";
  /** Whether a submit needs a value (not empty, null or absent). */
  required = false;
  value: unknown = null;
}

/** A named act on a view object: a button, a menu item, a command. */
export class Action extends BaseClass {
  name = "";
  label = "";
  enabled = true;
  /** A submit: it runs only when every field's value fits the field's full schema (required,
   * ranges, lengths), not only a draft's check. */
  submit = false;
}

/**
 * A reactive, serializable data object an app publishes to show data and take input. It stays on
 * the hub's side: subscribers only ever see its surface.
 */
export class ViewObject extends BaseClass {
  /** Its address: the id of its surface. */
  id: string;
  /** Its view type's name, which selects its A2UI form. */
  type = "ViewObject";
  /** The hub's sequence number of its last change. */
  version = 0;
  title = "";
  /** Data to show (read-only for subscribers). */
  data: JsonObject = {};
  fields: Record<string, Field> = {};
  actions: Record<string, Action> = {};

  constructor(id = "") {
    super();
    this.id = id;
  }

  protected addField(
    name: string,
    schema: FieldSchema,
    value: unknown = null,
    policy: FieldPolicy = "draft",
    options: { required?: boolean } = {},
  ): Field {
    if (!name) throw new Error("a field name must not be empty");
    const field = new Field();
    const required = options.required ?? false;
    Object.assign(field, { name, label: schema.title ?? name, schema, value, policy, required });
    this.fields[name] = field;
    return field;
  }

  protected addAction(
    name: string,
    label: string,
    enabled = true,
    options: { submit?: boolean } = {},
  ): Action {
    const action = new Action();
    Object.assign(action, { name, label, enabled, submit: options.submit ?? false });
    this.actions[name] = action;
    return action;
  }

  /** A field's value. */
  value<T = unknown>(field: string): T {
    return this.fields[field]?.value as T;
  }

  /** The object as plain JSON: its own values, each field (its value too: drafts are kept) and
   * each action as plain JSON. */
  override toJSON(): Record<string, unknown> {
    const json = super.toJSON();
    json.fields = Object.fromEntries(Object.entries(this.fields).map(([k, f]) => [k, f.toJSON()]));
    json.actions = Object.fromEntries(
      Object.entries(this.actions).map(([k, a]) => [k, a.toJSON()]),
    );
    return json;
  }

  /** Assigns what `toJSON` gave (a restore), and notifies once. Each field and action in `json`
   * updates the object's own one of that name, or is added; the object's fields and actions that
   * `json` does not name keep their values (an object created by a newer view type keeps the
   * defaults of what it added). */
  override fromJSON(json: Record<string, unknown>): this {
    const { fields, actions, ...rest } = json;
    const self = this as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(rest)) {
      if (UNSAFE_KEYS.has(key) || key.startsWith("_") || typeof self[key] === "function") continue;
      self[key] = value;
    }
    for (const [name, f] of entries(fields)) {
      const field = Object.hasOwn(this.fields, name) ? this.fields[name] : undefined;
      this.fields[name] = assign(field ?? new Field(), f, name);
    }
    for (const [name, a] of entries(actions)) {
      const action = Object.hasOwn(this.actions, name) ? this.actions[name] : undefined;
      this.actions[name] = assign(action ?? new Action(), a, name);
    }
    this.notify();
    return this;
  }
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The plain-object entries of a JSON map (none when it is not one), unsafe keys left out. */
function entries(map: unknown): [string, Record<string, unknown>][] {
  if (!isPlain(map)) return [];
  return Object.entries(map).filter(
    (e): e is [string, Record<string, unknown>] => !UNSAFE_KEYS.has(e[0]) && isPlain(e[1]),
  );
}

/** `target` with the values of `json` (its own keys only, without notifying), named `name`. */
function assign<T extends Field | Action>(
  target: T,
  json: Record<string, unknown>,
  name: string,
): T {
  const self = target as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(json)) {
    if (!Object.hasOwn(self, key) || key.startsWith("_") || typeof self[key] === "function")
      continue;
    self[key] = value;
  }
  target.name = name;
  return target;
}
