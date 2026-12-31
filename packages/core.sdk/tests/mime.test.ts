// A resource's MIME type comes from its name's extension: the file types apps/files knew
// (files.core's BUILTIN_FILE_TYPES), matched without regard to case (statewalker-root#827).

import { describe, expect, test } from "vitest";
import { Registry } from "../src/registry.js";
import { type Resource, Workspace } from "../src/workspace.js";

const mimeOf = (path: string) => {
  const ws = new Workspace({ id: "t/w", registry: new Registry(), mounts: ["p"] });
  return (ws.resolve(`resource://p/${path}`) as Resource).mime;
};

describe("a resource's MIME type", () => {
  test.each([
    ["a.md", "text/markdown"],
    ["a.markdown", "text/markdown"],
    ["a.txt", "text/plain"],
    ["a.log", "text/plain"],
    ["a.ts", "text/typescript"],
    ["a.tsx", "text/typescript"],
    ["a.js", "text/javascript"],
    ["a.mjs", "text/javascript"],
    ["a.json", "application/json"],
    ["a.jsonc", "application/json"],
    ["a.css", "text/css"],
    ["a.html", "text/html"],
    ["a.htm", "text/html"],
    ["a.svg", "image/svg+xml"],
    ["a.png", "image/png"],
    ["a.jpg", "image/jpeg"],
    ["a.jpeg", "image/jpeg"],
    ["a.gif", "image/gif"],
    ["a.webp", "image/webp"],
    ["a.pdf", "application/pdf"],
    ["a.csv", "text/csv"],
    ["a.tsv", "text/tab-separated-values"],
  ])("%s is %s", (path, mime) => expect(mimeOf(path)).toBe(mime));

  test("the extension's case does not matter", () => {
    expect(mimeOf("docs/Photo.JPG")).toBe("image/jpeg");
    expect(mimeOf("README.MD")).toBe("text/markdown");
  });

  test("an unknown or missing extension is application/octet-stream", () => {
    expect(mimeOf("a.xyz")).toBe("application/octet-stream");
    expect(mimeOf("Makefile")).toBe("application/octet-stream");
  });
});
