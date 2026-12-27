// What a command answered, drawn from its shape: rows as a table, an object as its properties.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ResultView } from "../../src/shell/result-view.js";

afterEach(cleanup);

const draw = (result: unknown) => {
  const client = {
    model: () => ({ result }),
    onChange: () => () => undefined,
    surface: () => ({}),
  };
  return render(
    <ResultView {...({ client, surfaceId: "r", props: {} } as never as ComponentProps)} />,
  );
};
const cells = (role: string) => screen.queryAllByRole(role).map((e) => e.textContent);

it("an answer of one list is a table, its plain values first", () => {
  draw({ files: [{ tags: ["x"], fileName: "a.md", size: 3 }, { fileName: "b.md" }] });
  expect(cells("columnheader")).toEqual(["File name", "Size", "Tags"]);
  expect(cells("cell")).toEqual(["a.md", "3", '["x"]', "b.md", "", ""]);
});

it("an object is its properties, a list in it drawn, what is deeper in one line", () => {
  draw({ done: true, names: ["a", "b"], more: { deep: { x: 1 } }, none: null });
  expect(cells("term")).toEqual(["Done", "Names", "More"]);
  expect(cells("listitem")).toEqual(["a", "b"]);
  expect(screen.getByText('{"deep":{"x":1}}')).toBeTruthy();
});

it("says how many rows it leaves out, and none of an empty list", () => {
  draw({ rows: Array.from({ length: 60 }, (_, n) => ({ n })) });
  expect(cells("cell")).toHaveLength(50);
  expect(screen.getByText("+ 10")).toBeTruthy();
  cleanup();
  draw({ rows: [] });
  expect(screen.getByText("0")).toBeTruthy();
});
