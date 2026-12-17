// The naming rules the kernel checks at assembly (ADRs fragment-and-key-naming, resource-views):
// a fragment's settings are local keys, and a resource view it provides has a well-known name or
// one under its id (statewalker/statewalker-root#836).
import { expect, test } from "vitest";
import {
  checkKeys,
  defineFragment,
  isViewName,
  provide,
  WELL_KNOWN_VIEWS,
} from "../src/fragment.js";
import { adapterToken, type View, viewToken } from "../src/tokens.js";

const assemble = (f: Parameters<typeof checkKeys>[0]) =>
  checkKeys(f, f.contributes?.({} as never) ?? []);

test("a setting's local key is [a-z0-9-] parts", () => {
  expect(() =>
    assemble(
      defineFragment({ id: "org.example.a", version: "1.0.0", settings: { "show-hidden": true } }),
    ),
  ).not.toThrow();
  expect(() =>
    assemble(
      defineFragment({ id: "org.example.a", version: "1.0.0", settings: { showHidden: true } }),
    ),
  ).toThrow(/setting "showHidden" is not a local key/);
});

test("a view is well-known or named under the fragment's id", () => {
  expect(WELL_KNOWN_VIEWS).toEqual(["text", "html", "thumb", "meta", "ast", "editor"]);
  expect(isViewName("org.example.js", "ast")).toBe(true);
  expect(isViewName("org.example.js", "org.example.js.minified")).toBe(true);
  expect(isViewName("org.example.js", "minified")).toBe(false);
  expect(isViewName("org.example.js", "org.example.other.minified")).toBe(false);
  const views = (name: string) =>
    defineFragment({
      id: "org.example.js",
      version: "1.0.0",
      contributes: () => [
        provide(adapterToken<View<string>>(`org.example.js/${name}`), {
          level: "resource",
          view: viewToken<string>(name),
          create: () => ({ open: async () => "" }),
        }),
      ],
    });
  expect(() => assemble(views("org.example.js.minified"))).not.toThrow();
  expect(() => assemble(views("minified"))).toThrow(/view "minified" is neither well-known/);
});
