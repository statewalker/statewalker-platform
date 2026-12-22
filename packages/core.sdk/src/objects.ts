// A fragment's Durable Object classes (statewalker/statewalker-root#940): declared in its host
// bindings, each by the module that exports it and its export's name,
//
//   defineFragment({ …, bindings: { objects: [
//     { name: "WORKSPACE", module: "@statewalker/system.agents/objects", export: "Workspace" },
//   ] } })
//
// so that a host that runs no Worker (plain Node's localHost) never imports the module: its classes
// may import `cloudflare:workers`. A host that runs the application's Worker exports each class
// from it under `objectClassOf` and binds it under `objectBindingOf` (devkit's build and CellB's
// project configuration; workerd and Cloudflare with statewalker/statewalker-root#941). The
// fragment's server methods reach the namespaces as `ctx.objects.<name>`; a host that binds none
// leaves `ctx.objects` undefined, and the fragment says what it cannot do there.
//
// Each class is constructed with the Worker's env, as any of its Durable Objects is: what it needs
// of the Worker's bindings it finds there under their `objectBindingOf` names.

import type { Catalog } from "./catalog.js";

/** One Durable Object class a fragment declares: its binding's local name, and where it is. */
export interface ObjectDeclaration {
  /** The name the fragment reaches it by (`ctx.objects.<name>`): letters, digits and `_`. */
  name: string;
  /** The module that exports the class, as the application's Worker imports it (a package's
   * export, resolved from the application's folder). */
  module: string;
  /** The class's export name in `module`. */
  export: string;
}

/** A Durable Object namespace, as Workers give one (`DurableObjectNamespace`): the part a fragment
 * uses. Its stubs are the host's. */
export interface ObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): unknown;
  getByName?(name: string): unknown;
}

/** One of the catalog's declared classes, as hosts configure it. */
export interface CatalogObject {
  fragment: string;
  name: string;
  /** Its binding in the Worker's env. */
  binding: string;
  /** Its export name in the Worker's module. */
  className: string;
  module: string;
  export: string;
}

const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
const EXPORT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const upper = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "_");

/** The binding of fragment `id`'s Durable Object class `name` in the Worker's env. */
export const objectBindingOf = (id: string, name: string) => `OBJECT__${upper(id)}__${upper(name)}`;

/** The export name of fragment `id`'s Durable Object class `name` in the Worker's module. */
export const objectClassOf = (id: string, name: string) =>
  `FragmentObject__${id.replace(/[^a-zA-Z0-9]/g, "_")}__${name.replace(/[^a-zA-Z0-9]/g, "_")}`;

/** The Durable Object classes the catalog's fragments declare. Throws on a name or an export a
 * Worker does not take, or on two declarations that would share a binding or a class name. */
export function objectsOf(catalog: Catalog): CatalogObject[] {
  const out: CatalogObject[] = [];
  const taken = new Map<string, string>();
  for (const f of catalog.fragments.values())
    for (const o of f.bindings?.objects ?? []) {
      if (!NAME.test(o.name)) throw new Error(`${f.id}: "${o.name}" is not a Durable Object name`);
      if (!EXPORT.test(o.export)) throw new Error(`${f.id}: "${o.export}" is not an export name`);
      if (!o.module) throw new Error(`${f.id}/${o.name}: no module`);
      const entry = {
        fragment: f.id,
        name: o.name,
        binding: objectBindingOf(f.id, o.name),
        className: objectClassOf(f.id, o.name),
        module: o.module,
        export: o.export,
      };
      for (const key of [`b:${entry.binding}`, `c:${entry.className}`]) {
        const other = taken.get(key);
        if (other)
          throw new Error(`${other} and ${f.id}/${o.name} would share ${key.slice(2)} on a host`);
        taken.set(key, `${f.id}/${o.name}`);
      }
      out.push(entry);
    }
  return out;
}

/** The catalog's Durable Object namespaces a Worker's `env` holds, by binding: what its fragment
 * cells give the fragments that declare them (`bindingsOf`). */
export function objectBindings(catalog: Catalog, env: object): Record<string, ObjectNamespace> {
  const bound = env as Record<string, ObjectNamespace | undefined>;
  const out: Record<string, ObjectNamespace> = {};
  for (const o of objectsOf(catalog)) {
    const binding = bound[o.binding];
    if (binding) out[o.binding] = binding;
  }
  return out;
}
