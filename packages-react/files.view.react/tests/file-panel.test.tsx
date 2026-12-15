/// <reference types="@testing-library/jest-dom" />
import "@testing-library/jest-dom/vitest";
// The file panel over a composite FilesApi of memory mounts, without the workbench: a small host
// keeps the folder, the sort and the selection, as the files fragment's view does, and lists the
// folder with files.core's `listFolder`.
import {
  composeFiles,
  DEFAULT_SORT,
  type EntryInfo,
  listFolder,
  type SortState,
} from "@statewalker/files.core";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilePanel, FileProperties, LONG_PRESS_MS, type PanelSelection } from "../src/index.js";

afterEach(cleanup);

const encoder = new TextEncoder();

async function storage(): Promise<FilesApi> {
  const a = new MemFilesApi();
  for (const [path, text] of Object.entries({
    "/notes/todo.md": "# todo",
    "/notes/deep/x.txt": "x",
    "/readme.md": "hi",
    "/big.bin": "0123456789".repeat(300),
  }))
    await a.write(path, [encoder.encode(text)]);
  return composeFiles([{ id: "a", files: a }]);
}

const MOUNTS: EntryInfo[] = [
  { uri: "file:///a", name: "Mount A", kind: "directory", size: 0, mtime: 0 },
];

function Host(props: {
  files: FilesApi;
  start?: string;
  onOpen?: (uri: string) => void;
  onContextMenu?: (uri: string | undefined, uris: readonly string[]) => void;
}) {
  const [folder, setFolder] = useState(props.start ?? "file:///a");
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const [entries, setEntries] = useState<EntryInfo[]>();
  const [selection, setSelection] = useState<PanelSelection>({ uris: [] });
  useEffect(() => {
    void listFolder(props.files, folder).then(setEntries);
  }, [props.files, folder]);
  return (
    <FilePanel
      folder={folder}
      sort={sort}
      entries={entries}
      selection={selection}
      mounts={MOUNTS}
      onEnter={setFolder}
      onGoUp={setFolder}
      onOpen={props.onOpen}
      onSortChange={setSort}
      onSelectionChange={setSelection}
      onContextMenu={props.onContextMenu}
      listFolder={(uri) => listFolder(props.files, uri)}
    />
  );
}

const row = (uri: string) => document.querySelector(`[data-uri="${uri}"]`) as HTMLElement;
const names = () =>
  [...document.querySelectorAll("[data-panel-body] [data-uri]")].map((r) =>
    r.getAttribute("data-uri"),
  );

describe("FilePanel", () => {
  it("shows the folder's entries, folders first, with sizes and types", async () => {
    render(<Host files={await storage()} />);
    await screen.findByText("readme.md");
    expect(screen.getByTestId("files-panel")).toHaveAttribute("data-folder", "file:///a");
    expect(names()).toEqual(["file:///a/notes", "file:///a/big.bin", "file:///a/readme.md"]);
    expect(row("file:///a/big.bin")).toHaveTextContent("2.9 KB");
    expect(row("file:///a/readme.md")).toHaveTextContent("MD");
    expect(row("file:///a/notes")).toHaveTextContent("Folder");
    expect(screen.getByRole("navigation", { name: "Folder" })).toHaveTextContent("Mount A");
  });

  it("enters a folder on a double click, goes up with `..` and Backspace", async () => {
    render(<Host files={await storage()} />);
    await screen.findByText("notes");
    fireEvent.doubleClick(row("file:///a/notes"));
    await screen.findByText("todo.md");
    expect(row("file:///a")).toHaveAttribute("data-kind", "up");
    fireEvent.doubleClick(row("file:///a"));
    await screen.findByText("readme.md");
    fireEvent.doubleClick(row("file:///a/notes"));
    await screen.findByText("todo.md");
    fireEvent.keyDown(screen.getByRole("grid"), { key: "Backspace" });
    await screen.findByText("readme.md");
  });

  it("calls onOpen on a file's double click", async () => {
    const onOpen = vi.fn();
    render(<Host files={await storage()} onOpen={onOpen} />);
    await screen.findByText("readme.md");
    fireEvent.doubleClick(row("file:///a/readme.md"));
    expect(onOpen).toHaveBeenCalledWith("file:///a/readme.md");
  });

  it("selects with clicks, Ctrl and Shift, and tells a right click's selection", async () => {
    const onContextMenu = vi.fn();
    render(<Host files={await storage()} onContextMenu={onContextMenu} />);
    await screen.findByText("readme.md");
    fireEvent.click(row("file:///a/notes"));
    fireEvent.click(row("file:///a/readme.md"), { shiftKey: true });
    await waitFor(() => expect(row("file:///a/big.bin")).toHaveAttribute("aria-selected", "true"));
    fireEvent.click(row("file:///a/big.bin"), { ctrlKey: true });
    await waitFor(() => expect(row("file:///a/big.bin")).toHaveAttribute("aria-selected", "false"));
    fireEvent.contextMenu(row("file:///a/notes"));
    expect(onContextMenu).toHaveBeenLastCalledWith("file:///a/notes", [
      "file:///a/notes",
      "file:///a/readme.md",
    ]);
  });

  it("on touch: a tap opens a file or enters a folder, a long press selects and tells its row", async () => {
    const onOpen = vi.fn();
    const onContextMenu = vi.fn();
    render(<Host files={await storage()} onOpen={onOpen} onContextMenu={onContextMenu} />);
    await screen.findByText("readme.md");
    const tap = (uri: string) => {
      fireEvent.pointerDown(row(uri), { pointerType: "touch" });
      fireEvent.pointerUp(row(uri), { pointerType: "touch" });
      fireEvent.click(row(uri));
    };
    tap("file:///a/readme.md");
    expect(onOpen).toHaveBeenCalledWith("file:///a/readme.md");
    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(row("file:///a/big.bin"), { pointerType: "touch" });
      act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    } finally {
      vi.useRealTimers();
    }
    expect(onContextMenu).toHaveBeenLastCalledWith("file:///a/big.bin", ["file:///a/big.bin"]);
    await waitFor(() => expect(row("file:///a/big.bin")).toHaveAttribute("aria-selected", "true"));
    tap("file:///a/notes");
    await screen.findByText("todo.md");
  });

  it("sorts by a column header's click, reversing on a second one", async () => {
    render(<Host files={await storage()} />);
    await screen.findByText("readme.md");
    fireEvent.click(screen.getByRole("button", { name: "Size" }));
    await waitFor(() =>
      expect(names()).toEqual(["file:///a/notes", "file:///a/readme.md", "file:///a/big.bin"]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Size" }));
    await waitFor(() =>
      expect(names()).toEqual(["file:///a/notes", "file:///a/big.bin", "file:///a/readme.md"]),
    );
    expect(screen.getAllByRole("columnheader")[1]).toHaveAttribute("aria-sort", "descending");
  });
});

describe("FileProperties", () => {
  it("shows the properties and runs the actions", () => {
    const onOpen = vi.fn();
    render(
      <FileProperties
        file={{
          uri: "file:///a/readme.md",
          name: "readme.md",
          kind: "Text file",
          size: "2 B (2 bytes)",
          modified: "today",
          type: "text/markdown",
          editor: "Markdown",
          storage: "Mount A (memory)",
        }}
        onOpen={onOpen}
      />,
    );
    expect(screen.getByText("text/markdown")).toBeInTheDocument();
    expect(screen.getByText("Opens in")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Copy Path" })).toBeDisabled();
  });
});
