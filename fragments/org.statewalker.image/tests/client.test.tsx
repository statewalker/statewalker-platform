// @vitest-environment jsdom
// The client half in jsdom (statewalker/statewalker-root#907): it registers ImageViewer, which
// reads the image's bytes through the page's content route (`start`'s context) and shows them
// from a blob URL, never from the data model; while it reads it says so, and a read that fails or
// finds nothing says that, in the view's own language (`labels`).

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { render, screen, waitFor } from "@testing-library/react";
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
