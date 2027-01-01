// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#907): it registers ImageViewer, which
// reads the image's bytes through the page's content route (`start`'s context) and shows them
// from a blob URL, never from the data model; while it reads it says so, and a read that fails or
// finds nothing says that, in the view's own language (`labels`).

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, ImageViewer, start } from "../client/client.js";
import { IMAGE_VIEWER } from "../src/api.js";
import fragment from "../src/index.js";

afterEach(() => {
  document.body.innerHTML = "";
});

const PIC = "resource://notes/pic.png";
const labels = { "viewer.loading": "Chargement…", "viewer.failed": "Illisible." };

function propsFor(model: object): ComponentProps {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === "viewer" ? model : undefined) as never);
  return { client, surfaceId: "viewer", props: {}, node: {} } as unknown as ComponentProps;
}

test("the fragment declares ImageViewer; activate registers it", () => {
  expect(fragment.client?.components).toEqual([IMAGE_VIEWER]);
  const component = vi.fn();
  activate({ component } as never);
  expect(component).toHaveBeenCalledWith(IMAGE_VIEWER, ImageViewer);
});

test("the viewer reads the image through the content route and shows it from a blob URL", async () => {
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const read = vi.fn(async () => bytes);
  start({ content: { read, write: vi.fn() } } as never);
  const createObjectURL = vi.fn(() => "blob:pic");
  const revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  const view = render(
    <ImageViewer {...propsFor({ uri: PIC, mime: "image/png", title: "pic.png", labels })} />,
  );
  expect(screen.getByRole("status").textContent).toBe("Chargement…");
  const img = (await screen.findByRole("img", { name: "pic.png" })) as HTMLImageElement;
  expect(img.getAttribute("src")).toBe("blob:pic");
  expect(read).toHaveBeenCalledWith(PIC);
  const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
  expect(blob.type).toBe("image/png");
  view.unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:pic");
});

test("a read that fails, or finds no bytes, says so", async () => {
  start({ content: { read: vi.fn(async () => undefined), write: vi.fn() } } as never);
  render(<ImageViewer {...propsFor({ uri: PIC, mime: "image/png", title: "pic.png", labels })} />);
  expect((await screen.findByRole("alert")).textContent).toContain("Illisible.");
  expect(screen.queryByRole("img")).toBeNull();
});

test("a new revision of the same file is read again, and the old blob URL revoked (gate pass 1, H1)", async () => {
  let n = 0;
  const read = vi.fn(async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, n]));
  start({ content: { read, write: vi.fn() } } as never);
  const createObjectURL = vi.fn(() => `blob:pic-${++n}`);
  const revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  const model = { uri: PIC, mime: "image/png", title: "pic.png", labels, rev: "a" };
  const view = render(<ImageViewer {...propsFor(model)} />);
  expect((await screen.findByRole("img")).getAttribute("src")).toBe("blob:pic-1");
  view.rerender(<ImageViewer {...propsFor({ ...model, rev: "b" })} />);
  await waitFor(() => expect(screen.getByRole("img").getAttribute("src")).toBe("blob:pic-2"));
  expect(read).toHaveBeenCalledTimes(2);
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:pic-1");
});

test("a stand-in with no image to show draws nothing, never a loading text (gate pass 1, H2)", async () => {
  const read = vi.fn();
  start({ content: { read, write: vi.fn() } } as never);
  const view = render(
    <ImageViewer {...propsFor({ uri: "", mime: "", title: "big.png", labels })} />,
  );
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.queryByRole("img")).toBeNull();
  expect(read).not.toHaveBeenCalled();
  view.unmount();
});

test("boxes drawn on the picture go to the tool whose button is pressed, in the picture's pixels", async () => {
  start({ content: { read: vi.fn(async () => new Uint8Array([1])), write: vi.fn() } } as never);
  Object.assign(URL, { createObjectURL: () => "blob:pic", revokeObjectURL: vi.fn() });
  const tools = [
    { label: "Hide…", command: "test/hide" },
    { label: "Cut…", command: "test/cut", one: true },
  ];
  const props = propsFor({ uri: PIC, mime: "image/png", title: "pic.png", tools });
  const run = vi.spyOn(props.client, "run").mockResolvedValue(undefined as never);
  const { container } = render(<ImageViewer {...props} />);
  const img = (await screen.findByRole("img")) as HTMLImageElement;
  // shown at half its size
  Object.defineProperties(img, { naturalWidth: { value: 400 }, naturalHeight: { value: 200 } });
  fireEvent.click(screen.getByRole("button", { name: "Mark areas" }));
  const surface = container.querySelector("[data-marking]") as HTMLElement;
  Object.defineProperty(surface, "clientWidth", { value: 200 });
  Object.assign(surface, {
    setPointerCapture: vi.fn(),
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 100 }),
  });
  const draw = (x: number, y: number, toX: number, toY: number) => {
    fireEvent(surface, new MouseEvent("pointerdown", { bubbles: true, clientX: x, clientY: y }));
    fireEvent(
      surface,
      new MouseEvent("pointermove", { bubbles: true, clientX: toX, clientY: toY }),
    );
    fireEvent(surface, new MouseEvent("pointerup", { bubbles: true }));
  };
  draw(110, 70, 60, 30);
  // a click draws nothing
  draw(110, 70, 111, 71);
  const first = { left: 100, top: 20, width: 100, height: 80 };
  fireEvent.click(screen.getByRole("button", { name: "Cut… (1)" }));
  expect(run).toHaveBeenCalledWith("viewer", {
    name: "marked",
    context: { command: "test/cut", areas: [first] },
  });
  // over the edge it ends there; one takes no second box
  draw(200, 110, 900, 900);
  expect(screen.queryByRole("button", { name: /Cut/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Hide… (2)" }));
  expect(run).toHaveBeenLastCalledWith("viewer", {
    name: "marked",
    context: {
      command: "test/hide",
      areas: [first, { left: 380, top: 180, width: 20, height: 20 }],
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "100, 20" }));
  expect(screen.getByRole("button", { name: "Cut… (1)" })).toBeTruthy();
});
