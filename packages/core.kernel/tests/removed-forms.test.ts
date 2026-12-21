// The old declaration API is gone (statewalker/statewalker-root#1014; ADR fragment-declaration-api
// and its amendments of 2026-12-21): each form below fails to compile (`@ts-expect-error`, checked
// by `pnpm typecheck`), and what stays at run time refuses it.

import { expect, test } from "vitest";
import * as kernel from "../src/index.js";
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  contribute,
  defineFragment,
  forward,
  Registry,
  Workspace,
} from "../src/index.js";

const Greet = commandToken("org.example.gone/greet", { title: "Greet" });

test("the removed forms do not compile", () => {
  // Checked by the compiler only: never called.
  const typeOnly = () => {
    // @ts-expect-error a token's types come from its schemas, never from type parameters
    commandToken<{ name: string }, string>("org.example.gone/typed", { title: "Typed" });
    // @ts-expect-error a token has a title
    commandToken("org.example.gone/bare", {});
    // @ts-expect-error a command's title is the token's, or `{ title }`
    command(Greet, async () => undefined, "Greet");
    // @ts-expect-error contributions are data, an array
    defineFragment({ id: "org.example.gone", contributes: () => [] });
    // @ts-expect-error a fragment's version is its package's
    defineFragment({ id: "org.example.gone", version: "1.0.0" });
    defineFragment({
      id: "org.example.gone",
      // @ts-expect-error its Workflows are its server part's (`defineServer(…, { workflows })`)
      bindings: { workflows: [] },
    });
    defineFragment({
      id: "org.example.gone",
      // @ts-expect-error a start's link has no server part: its adapter (`scope.get`) does
      start: (_scope, f) => void f.server,
    });
  };
  expect(typeof typeOnly).toBe("function");
});

test("no removed function is exported", () => {
  expect("reloadOn" in kernel).toBe(false);
});

test("a fragment's gateway is refused from the workspace: it is reached naming who acts", async () => {
  const Greeter = adapterToken<{ greet(): Promise<string> }>("org.example.gone/greeter");
  const registry = new Registry();
  const workspace = new Workspace({ id: "t/w", registry, mounts: [] });
  const calls: (string | undefined)[] = [];
  contribute(
    registry,
    defineFragment({
      id: "org.example.gone",
      server: { greet: () => "hi" },
      contributes: [adapter(Greeter, forward("greet"))],
    }),
    async (_method, _args, caller) => {
      calls.push(caller);
      return "hi";
    },
    { workspace, runtime: {} as never },
  );
  expect(() => workspace.require(Greeter)).toThrow(/a fragment's gateway/);
  expect(() => workspace.get(Greeter)).toThrow(/a fragment's gateway/);
  expect(await workspace.requireFor(Greeter, "alice").greet()).toBe("hi");
  expect(await workspace.requireFor(Greeter, undefined).greet()).toBe("hi");
  expect(calls).toEqual(["alice", undefined]);
});
