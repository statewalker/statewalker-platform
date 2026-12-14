// COPIED from statewalker-shared packages/shared-views/src/a2ui/tree.ts at 9dc9573 (NOTES.md §13).
// A surface's component tree, resolved against its data model without a DOM or an A2UI library:
// what CLIs print and agents read. Bindings come resolved (with the data path of each bound prop
// kept), a Button's action as its event and resolved context, and each component's `checks`
// evaluated as web_core evaluates the basic catalog's `required`, `numeric` and `length`.

import type { JsonObject } from "../objects/view-object.ts";
import { getPath } from "./paths.ts";
import { type A2uiComponent, PROFILE_KEY } from "./profile.ts";

/** What a surface is resolved from: its components (one has the id `root`) and its data model. */
export interface SurfaceContent {
  readonly components: readonly A2uiComponent[];
  readonly dataModel: JsonObject;
}

/** A component's check, evaluated. */
export interface CheckResult {
  /** The check function (`required`, `numeric`, `length`). */
  call: string;
  /** Its args, resolved. */
  args: JsonObject;
  /** Whether the value passes; undefined for a check this resolver does not know. */
  valid: boolean | undefined;
  /** The component's message for a failure. */
  message: string;
}

/** A resolved component. */
export interface SurfaceNode {
  id: string;
  /** The component's type (`Text`, `TextField`, `Button`, a custom one such as `Map`). */
  component: string;
  /** Its props, bindings and function calls resolved (`child`, `children`, `action`, `checks`
   * and `metadata` aside). */
  props: JsonObject;
  /** Prop → the data path it is bound to (where a TextField's `value` is written). */
  paths: Record<string, string>;
  /** The component's `metadata.extensions.sw_views` (such as a notice's `tone`). */
  hints: JsonObject;
  /** A Button's action: its event name and its context, resolved. */
  action?: { name: string; context: JsonObject };
  checks: CheckResult[];
  /** The messages of the checks that fail. */
  problems: string[];
  children: SurfaceNode[];
}

const isObject = (v: unknown): v is JsonObject =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** The path of a data binding (`{"@path": …}` or `{path: …}`), if `v` is one. */
function bindingPath(v: unknown): string | undefined {
  if (!isObject(v)) return undefined;
  const path = v["@path"] ?? v.path;
  return typeof path === "string" && Object.keys(v).length === 1 ? path : undefined;
}

/** The name of a function call (`{"@call": …}` or `{call: …}`), if `v` is one. */
function callName(v: unknown): string | undefined {
  if (!isObject(v)) return undefined;
  const call = v["@call"] ?? v.call;
  return typeof call === "string" ? call : undefined;
}

/** Text that reads as a number, or a number, as web_core's `Number(value)`. */
const numberOf = (v: unknown): number => Number(v);

/** Whether `args.value` passes a check of the basic catalog, as web_core 1.0 evaluates it;
 * undefined for a check this resolver does not know. */
export function evaluateCheck(call: string, args: JsonObject): boolean | undefined {
  const { value } = args;
  const min = typeof args.min === "number" ? args.min : undefined;
  const max = typeof args.max === "number" ? args.max : undefined;
  switch (call) {
    case "required":
      return !(
        value === undefined ||
        value === null ||
        value === "" ||
        (Array.isArray(value) && value.length === 0)
      );
    case "numeric": {
      const n = numberOf(value);
      if (Number.isNaN(n)) return false;
      return !((min !== undefined && n < min) || (max !== undefined && n > max));
    }
    case "length": {
      const n = typeof value === "string" || Array.isArray(value) ? value.length : 0;
      return !((min !== undefined && n < min) || (max !== undefined && n > max));
    }
    default:
      return undefined;
  }
}

/** `formatString`: each `${/path}` replaced by the value there ("" when absent). */
function formatString(template: string, model: JsonObject): string {
  return template.replace(/\$\{([^}]*)\}/g, (_, path: string) => {
    const v = getPath(model, path.trim());
    return v === undefined || v === null
      ? ""
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v);
  });
}

/** A dynamic value resolved against the data model: bindings read, `formatString` and the
 * checks evaluated, other function calls left as they are. */
function resolveValue(v: unknown, model: JsonObject): unknown {
  const path = bindingPath(v);
  if (path !== undefined) return getPath(model, path);
  const call = callName(v);
  if (call !== undefined) {
    const args = resolveValue((v as JsonObject).args ?? {}, model) as JsonObject;
    if (call === "formatString" && typeof args.value === "string") {
      return formatString(args.value, model);
    }
    return evaluateCheck(call, args) ?? v;
  }
  if (Array.isArray(v)) return v.map((x) => resolveValue(x, model));
  if (isObject(v))
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveValue(x, model)]));
  return v;
}

function checksOf(raw: unknown, model: JsonObject): CheckResult[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((check) => {
    if (!isObject(check)) return [];
    const call = callName(check.condition);
    if (call === undefined) return [];
    const args = resolveValue((check.condition as JsonObject).args ?? {}, model) as JsonObject;
    const message = typeof check.message === "string" ? check.message : `${call} failed`;
    return [{ call, args, valid: evaluateCheck(call, args), message }];
  });
}

/** Resolves a surface's component tree from its `root` (undefined when there is none). A child
 * id with no component is left out, and a component is resolved once (no cycles). */
export function resolveSurface(surface: SurfaceContent): SurfaceNode | undefined {
  const byId = new Map(surface.components.map((c) => [c.id, c]));
  const model = surface.dataModel;
  const seen = new Set<string>();
  const resolve = (id: string): SurfaceNode | undefined => {
    const component = byId.get(id);
    if (!component || seen.has(id)) return undefined;
    seen.add(id);
    const {
      id: _,
      component: type,
      child,
      children,
      action,
      checks,
      metadata,
      ...rest
    } = component;
    const props: JsonObject = {};
    const paths: Record<string, string> = {};
    for (const [key, value] of Object.entries(rest)) {
      const path = bindingPath(value);
      if (path !== undefined) paths[key] = path;
      props[key] = resolveValue(value, model);
    }
    const ids = [
      ...(typeof child === "string" ? [child] : []),
      ...(Array.isArray(children) ? children.filter((c) => typeof c === "string") : []),
    ];
    const event = isObject(action) && isObject(action.event) ? action.event : undefined;
    const results = checksOf(checks, model);
    const extensions =
      isObject(metadata) && isObject(metadata.extensions) ? metadata.extensions : {};
    const hints = extensions[PROFILE_KEY];
    return {
      id,
      component: type,
      props,
      paths,
      hints: isObject(hints) ? hints : {},
      ...(event && typeof event.name === "string"
        ? {
            action: {
              name: event.name,
              context: resolveValue(event.context ?? {}, model) as JsonObject,
            },
          }
        : {}),
      checks: results,
      problems: results.filter((r) => r.valid === false).map((r) => r.message),
      children: ids.flatMap((c) => resolve(c) ?? []),
    };
  };
  return resolve("root");
}

/** Every node of a tree, depth first. */
export function* walkTree(node: SurfaceNode | undefined): Generator<SurfaceNode> {
  if (!node) return;
  yield node;
  for (const child of node.children) yield* walkTree(child);
}
