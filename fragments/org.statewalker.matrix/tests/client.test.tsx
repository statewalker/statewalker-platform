// @vitest-environment jsdom
// The client half in jsdom: it registers MatrixPanel; the panel asks the homeserver (a stand-in
// probe here) and frames the client pointed at it, or says that nothing answers and names the
// command that starts it; Retry runs the view's refresh; with no homeserver set it asks nothing.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, FRAME_SANDBOX, MatrixPanel, setProbe } from "../client/client.js";
import { DEFAULT_CLIENT, DEFAULT_HOMESERVER, frameUrl, MATRIX_PANEL } from "../src/api.js";
import fragment from "../src/index.js";

afterEach(() => {
  document.body.innerHTML = "";
  setProbe(undefined);
});

function clientWith(model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === "matrix" ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: "matrix", props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const model = (homeserver = DEFAULT_HOMESERVER) => ({
  labels: {},
  client: DEFAULT_CLIENT,
  homeserver,
  frame: frameUrl(DEFAULT_CLIENT, homeserver),
  command: "pnpm matrix node",
  checks: 0,
});

test("the fragment declares MatrixPanel; activate registers it", () => {
  expect(fragment.client?.components).toEqual([MATRIX_PANEL]);
  const component = vi.fn();
  activate({ component } as never);
  expect(component).toHaveBeenCalledWith(MATRIX_PANEL, MatrixPanel);
});

test("a homeserver that answers: the client is framed, pointed at it", async () => {
  const probe = vi.fn(async () => true);
  setProbe(probe);
  const { props } = clientWith(model());
  render(<MatrixPanel {...props} />);
  const frame = (await screen.findByTitle("Matrix")) as HTMLIFrameElement;
  expect(frame.src).toBe(
    "http://localhost:5173/__cellb/client.html?hs=http%3A%2F%2F127.0.0.1%3A8008",
  );
  expect(probe).toHaveBeenCalledWith("http://127.0.0.1:8008");
  // sandboxed: the framed page never navigates the workbench; its origin is shown
  expect(frame.getAttribute("sandbox")).toBe(FRAME_SANDBOX);
  expect(frame.getAttribute("sandbox")).not.toContain("allow-top-navigation");
  expect(screen.getByText("http://localhost:5173 → http://127.0.0.1:8008")).toBeTruthy();
  expect(screen.getByText("Open in a new tab").closest("a")?.getAttribute("href")).toBe(frame.src);
});

test("no homeserver answers: the view says so, names the command, and Retry runs refresh", async () => {
  setProbe(async () => false);
  const { props, run } = clientWith(model());
  render(<MatrixPanel {...props} />);
  await screen.findByText(/No Matrix server answers at http:\/\/127\.0\.0\.1:8008\./);
  expect(
    screen.getByText(/Start it with pnpm matrix node in cellb\.dev's apps\/matrix/),
  ).toBeTruthy();
  expect(screen.queryByTitle("Matrix")).toBeNull();
  fireEvent.click(screen.getByText("Retry"));
  await waitFor(() => expect(run).toHaveBeenCalledWith("matrix", { name: "refresh", context: {} }));
});

test("no homeserver set: nothing is asked, the client is framed on its own origin", async () => {
  const probe = vi.fn(async () => false);
  setProbe(probe);
  const { props } = clientWith(model(""));
  render(<MatrixPanel {...props} />);
  const frame = (await screen.findByTitle("Matrix")) as HTMLIFrameElement;
  expect(frame.src).toBe("http://localhost:5173/__cellb/client.html");
  expect(probe).not.toHaveBeenCalled();
  expect(screen.getByText(/the client uses its own/)).toBeTruthy();
});

test("no address given: it says what Matrix is and opens the settings (#957)", () => {
  const { props, run } = clientWith({
    labels: {},
    client: "",
    homeserver: "",
    frame: "",
    checks: 0,
  });
  render(<MatrixPanel {...props} />);
  expect(screen.getByText(/open network for chats between people/)).toBeTruthy();
  expect(screen.queryByText("Retry")).toBeNull();
  fireEvent.click(screen.getByText("Open the settings"));
  expect(run).toHaveBeenCalledWith("matrix", { name: "settings", context: {} });
});

test("someone's own server does not answer: no word of how a developer starts one", async () => {
  setProbe(async () => false);
  const { props } = clientWith(model("https://matrix.example.com"));
  render(<MatrixPanel {...props} />);
  await screen.findByText(/ask whoever runs it whether it is on/);
  expect(screen.queryByText(/pnpm/)).toBeNull();
});
