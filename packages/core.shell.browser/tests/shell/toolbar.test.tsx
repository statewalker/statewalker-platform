// The Toolbar component: a view object's menu items as the kit's Toolbar (statewalker-platform#208),
// a button per item, one tab stop and the arrow keys between them, a click running the item.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PAGE, Toolbar } from "../../src/shell/workbench.js";

it("draws a view object's toolbar items in the kit's Toolbar, running an item on click", async () => {
  const runs: unknown[] = [];
  const client = {
    model: () => ({
      toolbar: [
        { command: "files/new", title: "New file", icon: "file-plus" },
        { command: "files/refresh", title: "Refresh" },
      ],
    }),
    onChange: () => () => {},
    run: async (_: string, action: unknown) => void runs.push(action),
  };
  render(
    <Toolbar {...({ client, surfaceId: "explorer", props: {} } as unknown as ComponentProps)} />,
  );
  const bar = screen.getByRole("toolbar");
  expect(bar.getAttribute("data-slot")).toBe("toolbar");
  const [first, second] = screen.getAllByRole("button");
  expect(first?.getAttribute("aria-label")).toBe("New file");
  expect(first?.getAttribute("data-slot")).toBe("toolbar-button");
  expect(second?.textContent).toBe("Refresh");
  act(() => bar.focus());
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first as HTMLElement, { key: "ArrowRight" });
  await act(() => new Promise((done) => setTimeout(done, 0)));
  expect(document.activeElement).toBe(second);
  fireEvent.click(second as HTMLElement);
  expect(runs).toEqual([
    { name: "run", context: { page: PAGE, command: "files/refresh", args: undefined } },
  ]);
});
