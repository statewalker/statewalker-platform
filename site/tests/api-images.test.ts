import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { inlineImages } from "../lib/inline-images.ts";

const diagrams = resolve(import.meta.dirname, "../../docs/diagrams/core");

it("puts a README's diagram into its API page", () => {
  const html = inlineImages('<p><img src="../core/parts.svg" alt="The parts"></p>', diagrams);
  const [, data = ""] =
    /src="data:image\/svg\+xml;base64,([^"]+)" alt="The parts"/.exec(html) ?? [];
  expect(Buffer.from(data, "base64").toString()).toBe(
    readFileSync(resolve(diagrams, "parts.svg"), "utf8"),
  );
});

it("leaves an image of another site as it is", () => {
  const html = '<img src="https://example.org/a.svg">';
  expect(inlineImages(html, diagrams)).toBe(html);
});
