/// <reference types="@testing-library/jest-dom" />
import "@testing-library/jest-dom/vitest";
// The tree over an ExplorerModel of memory mounts, without the workbench: the roots and the first
// mount's entries shown, a folder expanded on click, a double click opening a file, a right click
// describing the item, the keys moving the selection.
import { composeFiles, ExplorerModel, type MountInfo } from "@statewalker/files.core";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilesTree, LONG_PRESS_MS } from "../src/index.js";

afterEach(cleanup);

const encoder = new TextEncoder();

async function model(extra: readonly MountInfo[] = []) {
  const a = new MemFilesApi();
  for (const [path, text] of Object.entries({
    "/notes/todo.md": "# todo",
    "/notes/deep/x.txt": "x",
    "/readme.md": "hi",
  }))
    await a.write(path, [encoder.encode(text)]);
  const files = composeFiles([{ id: "a", files: a }]);
  const mounts: MountInfo[] = [
    { id: "a", title: "Mount A", backend: "memory", status: "ready" },
    ...extra,
  ];
  return new ExplorerModel({ storage: { files, mounts } });
}

const row = (uri: string) => document.querySelector(`[data-uri="${uri}"]`) as HTMLElement;

describe("FilesTree", () => {
  it("shows the roots and the first mount's entries", async () => {
    render(<FilesTree model={await model()} />);
    await screen.findByText("readme.md");
    expect(screen.getByRole("tree", { name: "Files" })).toBeInTheDocument();
    expect(row("file:///a")).toHaveAttribute("data-kind", "root");
    expect(row("file:///a")).toHaveAttribute("aria-expanded", "true");
    expect(row("file:///a")).toHaveTextContent("Mount A");
    expect(row("file:///a/notes")).toHaveAttribute("data-kind", "folder");
    expect(row("file:///a/readme.md")).toHaveAttribute("data-kind", "file");
    expect(row("file:///a/readme.md").querySelector("[data-icon]")).toHaveAttribute(
      "data-icon",
      "file-type",
    );
    expect(screen.getAllByRole("treeitem").map((r) => r.getAttribute("data-uri"))).toEqual([
      "file:///a",
      "file:///a/notes",
      "file:///a/readme.md",
    ]);
  });

  it("expands a folder on click, listing its children", async () => {
    const explorer = await model();
    render(<FilesTree model={explorer} />);
    await screen.findByText("notes");
    fireEvent.click(row("file:///a/notes"));
    await screen.findByText("todo.md");
    expect(row("file:///a/notes")).toHaveAttribute("aria-expanded", "true");
    expect(row("file:///a/notes/deep")).toHaveAttribute("aria-level", "3");
    expect(explorer.getState().selected).toBe("file:///a/notes");
    fireEvent.click(row("file:///a/notes"));
    await waitFor(() => expect(screen.queryByText("todo.md")).not.toBeInTheDocument());
  });

  it("opens a file on a double click and on Enter, not a folder", async () => {
    const onOpen = vi.fn();
    const explorer = await model();
    render(<FilesTree model={explorer} onOpen={onOpen} />);
    await screen.findByText("readme.md");
    fireEvent.doubleClick(row("file:///a/notes"));
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.doubleClick(row("file:///a/readme.md"));
    expect(onOpen).toHaveBeenCalledWith("file:///a/readme.md");
    act(() => explorer.select("file:///a/readme.md"));
    fireEvent.keyDown(screen.getByRole("tree"), { key: "Enter" });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("moves the selection with the keys and tells the host", async () => {
    const onSelectionChange = vi.fn();
    const explorer = await model();
    render(<FilesTree model={explorer} onSelectionChange={onSelectionChange} />);
    await screen.findByText("readme.md");
    const tree = screen.getByRole("tree");
    fireEvent.keyDown(tree, { key: "ArrowDown" });
    expect(explorer.getState().selected).toBe("file:///a");
    fireEvent.keyDown(tree, { key: "End" });
    expect(explorer.getState().selected).toBe("file:///a/readme.md");
    await waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith({
        uri: "file:///a/readme.md",
        kind: "file",
        name: "readme.md",
      }),
    );
    expect(row("file:///a/readme.md")).toHaveAttribute("aria-selected", "true");
  });

  it("describes the item under a right click", async () => {
    const onContextMenu = vi.fn();
    render(<FilesTree model={await model()} onContextMenu={onContextMenu} />);
    await screen.findByText("notes");
    fireEvent.contextMenu(row("file:///a/notes"));
    expect(onContextMenu).toHaveBeenLastCalledWith({
      uri: "file:///a/notes",
      kind: "folder",
      name: "notes",
    });
  });

  it("selects and describes the row a finger rests on, before the host's menu opens", async () => {
    const onContextMenu = vi.fn();
    const explorer = await model();
    render(<FilesTree model={explorer} onContextMenu={onContextMenu} />);
    await screen.findByText("readme.md");
    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(row("file:///a/readme.md"), { pointerType: "touch" });
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 1));
      expect(onContextMenu).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(onContextMenu).toHaveBeenLastCalledWith({
        uri: "file:///a/readme.md",
        kind: "file",
        name: "readme.md",
      });
      expect(explorer.getState().selected).toBe("file:///a/readme.md");
      // A finger that moves scrolls: no press.
      onContextMenu.mockClear();
      fireEvent.pointerDown(row("file:///a/notes"), { pointerType: "touch", clientY: 0 });
      fireEvent.pointerMove(row("file:///a/notes"), { pointerType: "touch", clientY: 30 });
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
      expect(onContextMenu).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a file on a tap, not on a mouse click or the release of a long press", async () => {
    const onOpen = vi.fn();
    render(<FilesTree model={await model()} onOpen={onOpen} />);
    await screen.findByText("readme.md");
    const file = row("file:///a/readme.md");
    fireEvent.pointerDown(file, { pointerType: "mouse" });
    fireEvent.click(file);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.pointerDown(file, { pointerType: "touch" });
    fireEvent.pointerUp(file, { pointerType: "touch" });
    fireEvent.click(file);
    expect(onOpen).toHaveBeenCalledWith("file:///a/readme.md");
    onOpen.mockClear();
    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(file, { pointerType: "touch" });
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
      fireEvent.pointerUp(file, { pointerType: "touch" });
      fireEvent.click(file);
    } finally {
      vi.useRealTimers();
    }
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("shows an unavailable mount greyed with its reason, in the given language", async () => {
    const explorer = await model([
      { id: "s3", title: "S3", backend: "s3", status: "unavailable", reason: "offline" },
    ]);
    const label = (key: string, _: unknown, english: string) =>
      key === "mounts.a" ? "Montage A" : english;
    render(<FilesTree model={explorer} label={label} />);
    await screen.findByText("readme.md");
    expect(row("file:///a")).toHaveTextContent("Montage A");
    expect(row("file:///s3")).toHaveAttribute("aria-disabled", "true");
    expect(row("file:///s3")).toHaveAttribute("data-status", "unavailable");
    expect(screen.getByTestId("files-mount-reason")).toHaveTextContent("offline");
  });
});
