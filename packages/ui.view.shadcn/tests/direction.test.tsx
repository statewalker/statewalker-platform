// Right-to-left (statewalker/statewalker-root#914, ADR rtl-and-white-labelling decision 4): the
// direction an element is written in, from the nearest `dir`; the arrow keys read for it; the
// directional icons mirrored in one place, `Icon()`.

import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Icon, inlineKey, isRtl } from "../src/index.js";

afterEach(cleanup);

it("reads the direction from the nearest dir, and swaps Left and Right only under rtl", () => {
  const { container } = render(
    <div dir="rtl">
      <span data-testid="in-rtl" />
      <div dir="ltr">
        <span data-testid="back-to-ltr" />
      </div>
    </div>,
  );
  const inRtl = container.querySelector("[data-testid=in-rtl]") as Element;
  const ltr = container.querySelector("[data-testid=back-to-ltr]") as Element;
  expect([isRtl(inRtl), isRtl(ltr), isRtl(document.body)]).toEqual([true, false, false]);
  expect(inlineKey("ArrowLeft", inRtl)).toBe("ArrowRight");
  expect(inlineKey("ArrowRight", inRtl)).toBe("ArrowLeft");
  expect(inlineKey("ArrowDown", inRtl)).toBe("ArrowDown");
  expect(inlineKey("ArrowLeft", ltr)).toBe("ArrowLeft");
});

it("mirrors the directional icons under rtl, and only those", () => {
  const { container } = render(
    <>
      <Icon name="chevron-right" />
      <Icon name="send" />
      <Icon name="list-tree" />
      <Icon name="folder" />
      <Icon name="chevron-down" />
    </>,
  );
  const mirrored = [...container.querySelectorAll("[data-icon]")]
    .filter((e) => e.getAttribute("class")?.includes("rtl:-scale-x-100"))
    .map((e) => e.getAttribute("data-icon"));
  expect(mirrored).toEqual(["chevron-right", "send", "list-tree"]);
});

it("gives Radix's primitives the direction: under rtl, ArrowLeft moves to the next tab", async () => {
  const { DirectionProvider, Tabs, TabsList, TabsTrigger } = await import("../src/index.js");
  const { fireEvent, screen, act } = await import("@testing-library/react");
  render(
    <DirectionProvider dir="rtl">
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">A</TabsTrigger>
          <TabsTrigger value="b">B</TabsTrigger>
          <TabsTrigger value="c">C</TabsTrigger>
        </TabsList>
      </Tabs>
    </DirectionProvider>,
  );
  const a = screen.getByRole("tab", { name: "A" });
  act(() => a.focus());
  fireEvent.keyDown(a, { key: "ArrowLeft" });
  // Radix's roving focus moves the focus a tick later
  await vi.waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "B" })),
  );
});
