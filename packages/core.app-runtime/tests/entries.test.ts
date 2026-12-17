// The main entry is what an application ships; a test client is not part of it
// (statewalker/statewalker-root#836): `Subscriber` comes from `./testing` only.
import { expect, test } from "vitest";
import * as main from "../src/index.js";
import * as testing from "../src/testing.js";

test("the test client is in ./testing, not in the main entry", () => {
  expect("Subscriber" in main).toBe(false);
  expect(typeof testing.Subscriber).toBe("function");
});

test("the main entry does not re-export the kernel's tool names", () => {
  expect("toolName" in main).toBe(false);
  expect("commandOfTool" in main).toBe(false);
});
