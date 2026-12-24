// @vitest-environment jsdom
// The client half in jsdom: it registers the viewer the fragment declares, which reads its file
// through the page's content route and says so when it cannot be read. PDFium draws in a worker,
// which jsdom lacks: the page checks of apps/files open a real PDF.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, start } from "../client/client.js";
import { PDF_VIEWER } from "../src/api.js";
import fragment from "../src/index.js";

afterEach(cleanup);

const viewers = () => {
  const found = new Map<string, ComponentType<ComponentProps>>();
  activate({ component: (name: string, c: never) => found.set(name, c) } as never);
  return found;
};

test("the client half registers the components the fragment declares", () => {
  expect([...viewers().keys()]).toEqual(fragment.client?.components);
});

test("a file that cannot be read says so, in the view's language", async () => {
  const read = vi.fn(async () => undefined);
  start({ content: { read, write: vi.fn() } } as never);
  const Viewer = viewers().get(PDF_VIEWER) as ComponentType<ComponentProps>;
  const client = new ClientStub("test");
  const model = {
    uri: "resource://n/a.pdf",
    title: "a.pdf",
    rev: "1",
    labels: { "viewer.failed": "Illisible." },
  };
  vi.spyOn(client, "model").mockImplementation((() => model) as never);
  const props = { client, surfaceId: "viewer", props: {}, node: {} } as unknown as ComponentProps;
  render(<Viewer {...props} />);
  expect((await screen.findByRole("alert", {}, { timeout: 10_000 })).textContent).toBe(
    "Illisible.",
  );
  expect(read).toHaveBeenCalledWith(model.uri);
}, 20_000);
