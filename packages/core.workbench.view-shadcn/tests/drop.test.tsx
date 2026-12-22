// A drop target (`useDrop`): entries dragged from a view of the page, and files dragged from the
// computer (the OS's file explorer), each sent as the view object's `drop` action.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DRAG_TYPE, useDrop } from "../src/workbench.js";

afterEach(cleanup);

function Target({ p, to }: { p: ComponentProps; to: string }) {
  const drop = useDrop(p, to);
  return (
    <div data-testid="target" data-over={drop.over} {...drop.props}>
      folder
    </div>
  );
}

function draw() {
  const runs: unknown[] = [];
  const client = {
    model: () => ({}),
    onChange: () => () => {},
    run: async (_: string, action: unknown) => void runs.push(action),
  };
  const p = { client, surfaceId: "explorer", props: {} } as unknown as ComponentProps;
  render(<Target p={p} to="resource://notes/docs" />);
  return { runs, target: screen.getByTestId("target") };
}

/** A DataTransfer as a drag carries it: its types, its data by type, its files. */
const transfer = (data: Record<string, string>, files: File[] = []) => ({
  types: [...Object.keys(data), ...(files.length ? ["Files"] : [])],
  getData: (type: string) => data[type] ?? "",
  files,
  dropEffect: "none",
});

const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));

it("takes entries dragged from a view: their URIs", async () => {
  const { runs, target } = draw();
  const dataTransfer = transfer({ [DRAG_TYPE]: "resource://notes/a.md\nresource://notes/b.md" });
  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(false); // accepted: default prevented
  fireEvent.drop(target, { dataTransfer });
  await settle();
  expect(runs).toEqual([
    {
      name: "drop",
      context: {
        from: ["resource://notes/a.md", "resource://notes/b.md"],
        to: "resource://notes/docs",
      },
    },
  ]);
});

it("takes files dragged from the computer: each its name and its bytes as base64", async () => {
  const { runs, target } = draw();
  const files = [
    new File(["hello"], "hello.txt", { type: "text/plain" }),
    new File([new Uint8Array([0, 1, 2])], "bytes.bin"),
  ];
  const dataTransfer = transfer({}, files);
  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(false);
  expect(target.getAttribute("data-over")).toBe("true");
  fireEvent.drop(target, { dataTransfer });
  await settle();
  expect(runs).toEqual([
    {
      name: "drop",
      context: {
        files: [
          { name: "hello.txt", base64: "aGVsbG8=" },
          { name: "bytes.bin", base64: "AAEC" },
        ],
        to: "resource://notes/docs",
      },
    },
  ]);
});

it("leaves any other drag to the page: plain text is not a drop here", () => {
  const { runs, target } = draw();
  const dataTransfer = transfer({ "text/plain": "hello" });
  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(true); // not prevented
  fireEvent.drop(target, { dataTransfer });
  expect(runs).toEqual([]);
});
