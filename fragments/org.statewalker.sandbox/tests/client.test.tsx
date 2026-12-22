// @vitest-environment jsdom
// The sandbox fragment's client half (statewalker/statewalker-root#848, S1): the grant panel shows
// the grant, "none" for each empty part, and the offered commands unchecked; Apply sends the view's
// `grant` action; `start` keeps the page's context and opens the sandbox view. Without the page's
// `narrow`, no sandbox opens.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ClientStub } from "@statewalker/webrun-views";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  activate,
  SandboxGrant,
  SandboxScript,
  SandboxWorkspace,
  start,
} from "../client/client.js";
import { SANDBOX_VIEW } from "../src/api.js";
import fragment from "../src/index.js";

afterEach(cleanup);

const offered = [
  { id: "org.statewalker.notes/add", title: "Add Note", access: "write" },
  { id: "org.statewalker.notes/list", title: "List Notes", access: "read" },
];

const stub = (model: object) => {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockReturnValue(model as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: SANDBOX_VIEW, props: {}, node: {} } as never;
  return { props, run };
};

it("is the client half the fragment declares, with its runtime and the iframe's page", () => {
  const src = join(import.meta.dirname, "../src");
  expect(fragment.client?.source).toBe("../client/client.tsx");
  for (const source of [fragment.client?.source, ...Object.values(fragment.client?.entries ?? {})])
    expect(existsSync(join(src, String(source))), String(source)).toBe(true);
  const page = readFileSync(join(src, "assets/frame.html"), "utf8");
  expect(page).toContain("default-src 'none'; script-src 'self' blob:; connect-src 'none'");
  expect(page).toContain('src="../runtime.js"');
});

it("registers its components, and leaves the sandbox view's tab to its view type", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith("SandboxWorkspace", SandboxWorkspace);
  // it only says that the view shows an embedded page
  expect(surface.mock.calls).toEqual([[{ match: SANDBOX_VIEW, embeds: true }]]);
  const type = fragment.contributes?.find((c) => c.kind === "viewType");
  expect(type).toMatchObject({ title: "Sandbox", icon: "app-window" });
});

it("shows an empty grant as none, the offered commands unchecked", () => {
  const { props } = stub({ grant: { commands: [], network: [] }, revision: 0, offered });
  render(<SandboxGrant {...(props as Parameters<typeof SandboxGrant>[0])} />);
  expect(screen.getByTestId("grant-folder").textContent).toBe("none");
  expect(screen.getByTestId("grant-commands").textContent).toBe("none");
  expect(screen.getByTestId("grant-network").textContent).toBe("none");
  for (const c of offered)
    expect(
      screen.getByRole("checkbox", { name: new RegExp(c.title) }).getAttribute("aria-checked"),
    ).toBe("false");
  expect(screen.queryByText(/system\./)).toBeNull();
});

it("applies what is checked and typed through the view's grant action", () => {
  const { props, run } = stub({ grant: { commands: [], network: [] }, revision: 0, offered });
  render(<SandboxGrant {...(props as Parameters<typeof SandboxGrant>[0])} />);
  fireEvent.click(screen.getByRole("checkbox", { name: /List Notes/ }));
  fireEvent.change(screen.getByLabelText(/Folder/), { target: { value: "resource://notes/demo" } });
  fireEvent.change(screen.getByLabelText(/Network/), {
    target: { value: "https://api.example.org, http://127.0.0.1:9" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expect(run).toHaveBeenCalledWith(SANDBOX_VIEW, {
    name: "grant",
    context: {
      folder: "resource://notes/demo",
      commands: ["org.statewalker.notes/list"],
      network: ["https://api.example.org", "http://127.0.0.1:9"],
    },
  });
});

it("shows a granted grant", () => {
  const grant = {
    folder: "resource://notes/demo",
    commands: ["org.statewalker.notes/list"],
    network: ["https://api.example.org"],
  };
  const { props } = stub({ grant, revision: 3, offered });
  render(<SandboxGrant {...(props as Parameters<typeof SandboxGrant>[0])} />);
  expect(screen.getByTestId("grant-folder").textContent).toBe("resource://notes/demo");
  expect(screen.getByTestId("grant-commands").textContent).toBe("org.statewalker.notes/list");
  expect(screen.getByRole("checkbox", { name: /List Notes/ }).getAttribute("aria-checked")).toBe(
    "true",
  );
});

it("opens no sandbox on a page that cannot narrow its token", async () => {
  await start({ run: vi.fn(async () => ({})), content: {} as never });
  const { props } = stub({ grant: { commands: [], network: [] }, revision: 0, offered });
  render(<SandboxScript {...(props as Parameters<typeof SandboxScript>[0])} />);
  expect(await screen.findByText(/cannot narrow its token/)).toBeTruthy();
  expect(document.querySelector("iframe")).toBeNull();
});

it("start keeps the page's context and opens nothing: the application's layout does (#340)", async () => {
  const run = vi.fn(async () => ({}));
  await start({ run, content: {} as never, narrow: vi.fn() });
  expect(run).not.toHaveBeenCalled();
});

it("a guide's example fills the grant form and the script, and applies and runs nothing", async () => {
  await start({ run: vi.fn(async () => ({})), content: {} as never });
  const { props, run } = stub({ grant: { commands: [], network: [] }, revision: 0, offered });
  render(<SandboxWorkspace {...(props as Parameters<typeof SandboxWorkspace>[0])} />);
  expect(screen.getByText(/runs untrusted code/i)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Write with permission/ }));
  for (const name of [/List Notes/, /Add Note/])
    expect(screen.getByRole("checkbox", { name }).getAttribute("aria-checked")).toBe("true");
  expect((screen.getByRole("textbox", { name: "Script" }) as HTMLTextAreaElement).value).toContain(
    "org.statewalker.notes/add",
  );
  fireEvent.click(screen.getByRole("button", { name: /One folder/ }));
  expect((screen.getByLabelText(/Folder/) as HTMLInputElement).value).toBe("resource://notes/demo");
  expect(screen.getByRole("checkbox", { name: /Add Note/ }).getAttribute("aria-checked")).toBe(
    "false",
  );
  expect(run).not.toHaveBeenCalled();
});
