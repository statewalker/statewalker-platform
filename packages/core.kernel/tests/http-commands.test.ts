// A command a fragment serves over HTTP (statewalker/statewalker-root#834): exposed to "http" it
// is served at <prefix>/commands/<id>; declaring `http: { method, path }` serves it at
// <prefix>/http/<fragment id>/<path> too, and exposes it to "http".
import { expect, test } from "vitest";
import { checkKeys, command, contribute, defineFragment } from "../src/fragment.js";
import { matchHttpPath } from "../src/keys.js";
import { Registry } from "../src/registry.js";
import { commandToken, type HttpRoute } from "../src/tokens.js";

const ID = "org.example.web";
const fragment = (...http: { method: string; path: string }[]) =>
  defineFragment({
    id: ID,
    version: "1.0.0",
    contributes: () =>
      http.map((h, i) =>
        command(commandToken(`${ID}/c${i}`, { http: h as HttpRoute }), async () => i),
      ),
  });
const assemble = (f: ReturnType<typeof fragment>) =>
  checkKeys(f, f.contributes?.({} as never) ?? []);

test("a declared route: a method and a path of [a-z0-9.-] segments or :params", () => {
  expect(() => assemble(fragment({ method: "GET", path: "notes/:name" }))).not.toThrow();
  expect(() => assemble(fragment({ method: "POST", path: "notes" }))).not.toThrow();
  expect(() => assemble(fragment({ method: "FETCH", path: "notes" }))).toThrow(
    /command "org.example.web\/c0": HTTP method "FETCH"/,
  );
  for (const path of ["", "/notes", "notes/", "Notes", "notes/../x", "a//b", "notes/:"])
    expect(() => assemble(fragment({ method: "GET", path })), path).toThrow(/HTTP path/);
});

test("two commands of a fragment cannot declare one route", () => {
  expect(() =>
    assemble(
      fragment({ method: "GET", path: "notes/:name" }, { method: "GET", path: "notes/:id" }),
    ),
  ).toThrow(/route GET notes\/:id is taken/);
  expect(() =>
    assemble(
      fragment({ method: "GET", path: "notes/:name" }, { method: "PUT", path: "notes/:name" }),
    ),
  ).not.toThrow();
});

test("the registry keeps a command's route, and a route exposes it to http", () => {
  const registry = new Registry();
  const f = defineFragment({
    id: ID,
    version: "1.0.0",
    contributes: () => [
      command(
        commandToken(`${ID}/get`, { http: { method: "GET", path: "notes/:name" } }),
        async () => 1,
      ),
      command(commandToken(`${ID}/run`, { expose: ["http", "mcp"] }), async () => 2),
      command(commandToken(`${ID}/page`), async () => 3),
    ],
  });
  contribute(registry, f, async () => undefined, {} as never);
  expect(registry.command(`${ID}/get`)).toMatchObject({
    expose: ["http"],
    http: { method: "GET", path: "notes/:name" },
  });
  expect(registry.command(`${ID}/run`)?.expose).toEqual(["http", "mcp"]);
  expect(registry.command(`${ID}/page`)?.expose).toEqual([]);
});

test("a route's path matches a request's, giving its params", () => {
  expect(matchHttpPath("notes/:name", "notes/a.md")).toEqual({ name: "a.md" });
  expect(matchHttpPath("notes/:name/raw", "notes/a%20b/raw")).toEqual({ name: "a b" });
  expect(matchHttpPath("notes", "notes")).toEqual({});
  expect(matchHttpPath("notes/:name", "notes")).toBeUndefined();
  expect(matchHttpPath("notes/:name", "notes/a/b")).toBeUndefined();
  expect(matchHttpPath("notes", "other")).toBeUndefined();
  // a malformed parameter matches nothing, never throws
  expect(matchHttpPath("notes/:name", "notes/%E0")).toBeUndefined();
});
