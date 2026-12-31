import { describe, expect, test } from "vitest";
import { greet } from "../src/greet.ts";

describe("greet", () => {
  test("says hello by name", () => {
    expect(greet("Alice")).toBe("Hello, Alice!");
  });
  test("ends with an exclamation mark", () => {
    expect(greet("")).toMatch(/!$/);
  });
});
