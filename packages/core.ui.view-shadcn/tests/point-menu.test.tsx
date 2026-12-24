import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PointMenu } from "../src/internal/components/point-menu.js";

// jsdom lacks what Radix's popper measures with
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

describe("PointMenu", () => {
  it("lists its entries at a point; a choice closes it, then runs the entry", () => {
    const calls: string[] = [];
    const onClose = vi.fn(() => calls.push("close"));
    render(
      <PointMenu
        at={{ x: 10, y: 20 }}
        label="File"
        onClose={onClose}
        items={[
          { label: "Open", hint: "Ctrl+O", onSelect: () => calls.push("open") },
          {
            label: "Delete",
            separator: true,
            destructive: true,
            onSelect: () => calls.push("delete"),
          },
        ]}
      />,
    );
    expect(screen.getByRole("menu", { name: "File" })).toBeTruthy();
    expect(screen.getAllByRole("menuitem").map((e) => e.textContent)).toEqual([
      "OpenCtrl+O",
      "Delete",
    ]);
    expect(screen.getAllByRole("separator")).toHaveLength(1);
    fireEvent.click(screen.getByText("Open"));
    // closed first (by the menu, and again by Radix as it closes), the entry run once
    expect(calls[0]).toBe("close");
    expect(calls.filter((c) => c === "open")).toHaveLength(1);
    expect(calls.indexOf("open")).toBeGreaterThan(0);
  });

  it("keeps a column for icons when any entry has one", () => {
    render(
      <PointMenu
        at={{ x: 0, y: 0 }}
        label="Tree"
        onClose={() => {}}
        items={[
          { label: "New File", icon: "file", onSelect: () => {} },
          { label: "Refresh", onSelect: () => {} },
        ]}
      />,
    );
    const [withIcon, without] = screen.getAllByRole("menuitem");
    expect(withIcon?.querySelector("svg")).toBeTruthy();
    expect(without?.firstElementChild?.tagName).toBe("SPAN");
  });

  it("titles a group and opens a submenu", async () => {
    const chosen = vi.fn();
    render(
      <PointMenu
        at={{ x: 0, y: 0 }}
        label="View"
        onClose={() => {}}
        items={[
          { label: "Jobs", heading: "Activity", onSelect: () => {} },
          {
            label: "Appearance",
            onSelect: () => {},
            items: [{ label: "Dark", onSelect: chosen }],
          },
        ]}
      />,
    );
    expect(screen.getByText("Activity").closest("[role=menuitem]")).toBeNull();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Appearance" }), { key: "ArrowRight" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Dark" }));
    expect(chosen).toHaveBeenCalledTimes(1);
  });
});
