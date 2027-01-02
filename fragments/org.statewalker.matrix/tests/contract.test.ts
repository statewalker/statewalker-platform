// The fragment's contract: its id is its api's ID, its one command is under it and not exposed to
// agents, the tokens are plain data, and it has no server part. frameUrl builds the framed
// address from the settings.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is its api's ID; its command is under it, for people only", () => {
  expect(fragment.id).toBe(api.ID);
  expect(api.ShowMatrix.id).toBe(`${api.ID}/show`);
  expect(api.ShowMatrix.expose).toBeUndefined();
  expect(api.MATRIX_TYPE).toBe(`${api.ID}/matrix`);
});

test("every command declares its title, its output and descriptions", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data", () => {
  for (const [name, value] of Object.entries(api)) {
    if (typeof value === "function") continue;
    expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
  }
});

test("a command, a view, two settings; no server part; no address by default", () => {
  expect(declaredContributions(runtimeHalf)?.map((c) => c.kind)).toEqual([
    "command",
    "viewType",
    // its page of the help
    "adapter",
    "settingsGroup",
    "setting",
    "setting",
  ]);
  expect(fragment.server).toBeUndefined();
  expect(runtimeHalf.settings).toEqual({
    client: "",
    homeserver: "",
  });
  expect(api.START_COMMAND).toBe("pnpm matrix node");
});

test("frameUrl: the client with the homeserver as ?hs=, or as it is; nothing for a bad address", () => {
  expect(api.frameUrl(api.DEFAULT_CLIENT, api.DEFAULT_HOMESERVER)).toBe(
    "http://localhost:5173/__cellb/client.html?hs=http%3A%2F%2F127.0.0.1%3A8008",
  );
  expect(api.frameUrl("http://localhost:5173/__cellb/client.html?x=1", "https://m.example/")).toBe(
    "http://localhost:5173/__cellb/client.html?x=1&hs=https%3A%2F%2Fm.example",
  );
  expect(api.frameUrl(" http://localhost:5173/__cellb/client.html ", " ")).toBe(
    "http://localhost:5173/__cellb/client.html",
  );
  // as a person types them
  expect(api.frameUrl("chat.cabin.example", "matrix.cabin.example/")).toBe(
    "https://chat.cabin.example/?hs=https%3A%2F%2Fmatrix.cabin.example",
  );
  expect(api.frameUrl("localhost:5173/client.html", "")).toBe("http://localhost:5173/client.html");
  expect(api.frameUrl("javascript:alert(1)", "")).toBeUndefined();
  expect(api.frameUrl("not a url", "")).toBeUndefined();
});
