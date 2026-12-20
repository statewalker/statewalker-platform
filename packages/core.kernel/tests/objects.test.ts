// A fragment's Durable Object classes (statewalker/statewalker-root#940): declared by module and
// export, named per fragment on a host, and given to the declaring fragment's server methods only.

import { expect, test } from "vitest";
import {
  bindingsOf,
  defineFragment,
  newCatalog,
  objectBindingOf,
  objectBindings,
  objectClassOf,
  objectsOf,
} from "../src/index.js";

const declared = defineFragment({
  id: "org.example.objects",
  version: "1.0.0",
  bindings: { objects: [{ name: "COUNTER", module: "@example/objects/do", export: "Counter" }] },
});
const plain = defineFragment({ id: "org.example.plain", version: "1.0.0" });

test("the catalog's classes, each with its binding and class name per fragment", () => {
  expect(objectsOf(newCatalog([], [declared, plain]))).toEqual([
    {
      fragment: "org.example.objects",
      name: "COUNTER",
      binding: "OBJECT__ORG_EXAMPLE_OBJECTS__COUNTER",
      className: "FragmentObject__org_example_objects__COUNTER",
      module: "@example/objects/do",
      export: "Counter",
    },
  ]);
});

test("a name or an export a Worker does not take, or two sharing a binding, fail", () => {
  const bad = (objects: { name: string; module: string; export: string }[], id = "org.example.b") =>
    objectsOf(newCatalog([], [defineFragment({ id, version: "1.0.0", bindings: { objects } })]));
  expect(() => bad([{ name: "a-b", module: "m", export: "X" }])).toThrow(
    /not a Durable Object name/,
  );
  expect(() => bad([{ name: "A", module: "m", export: "x-y" }])).toThrow(/not an export name/);
  expect(() => bad([{ name: "A", module: "", export: "X" }])).toThrow(/no module/);
  const twins = newCatalog(
    [],
    [
      defineFragment({
        id: "org.example.a-b",
        version: "1.0.0",
        bindings: { objects: [{ name: "X", module: "m", export: "X" }] },
      }),
      defineFragment({
        id: "org.example.a.b",
        version: "1.0.0",
        bindings: { objects: [{ name: "X", module: "m", export: "X" }] },
      }),
    ],
  );
  expect(() => objectsOf(twins)).toThrow(/would share/);
});

test("ctx.objects holds the fragment's own namespaces only, where the host binds them", () => {
  const ns = { idFromName: (n: string) => n, get: (id: unknown) => id };
  const env = { [objectBindingOf(declared.id, "COUNTER")]: ns, OTHER: {} };
  const host = { objects: objectBindings(newCatalog([], [declared, plain]), env) };
  expect(bindingsOf(declared, host, "alice/rt").objects).toEqual({ COUNTER: ns });
  expect(bindingsOf(plain, host, "alice/rt").objects).toBeUndefined();
  expect(bindingsOf(declared, {}, "alice/rt").objects).toBeUndefined();
  expect(objectClassOf(declared.id, "COUNTER")).toBe(
    "FragmentObject__org_example_objects__COUNTER",
  );
});
