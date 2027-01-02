// @vitest-environment jsdom
// How many of a row's buttons are shown, where a button's width depends on which ones are.

import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { useFitting } from "../../src/shell/fitting.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A row 100 px wide; its last button stands apart from the others only once all are shown. */
function Row() {
  const row = useRef<HTMLDivElement>(null);
  const ids = ["a", "b", "c"];
  const count = useFitting(row, ids);
  return (
    <div ref={row} data-testid="row">
      {ids.map((id, i) => (
        <button
          key={id}
          type="button"
          data-fit={id}
          style={{ marginInlineStart: i === 0 && count === 3 ? "10px" : "0px" }}
        />
      ))}
      <output>{count}</output>
    </div>
  );
}

test("a button that is narrower beside fewer others does not make the row count for ever", () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(31);
  const { container } = render(<Row />);
  expect(container.querySelector("output")?.textContent).toBe("1");
});
