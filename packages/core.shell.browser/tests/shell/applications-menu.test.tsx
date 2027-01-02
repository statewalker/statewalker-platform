// The menu of the person's applications: which one is open, switching, a new one, a new name.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ListedApplication } from "../../src/connection/index.js";
import { ApplicationsMenu, type ApplicationsOfPage } from "../../src/shell/applications-menu.js";

afterEach(cleanup);

const one = (id: string, name: string, more: Partial<ListedApplication> = {}) =>
  ({
    id,
    name,
    runtime: `ada/${id}`,
    kind: "notes",
    owner: "ada",
    role: "owner",
    others: 0,
    created: 1,
    used: Date.now() - 3 * 3_600_000,
    ...more,
  }) as ListedApplication;
const HARBOUR = one("harbour", "Quiet Harbour");
const MEADOW = one("meadow", "Bright Meadow", { owner: "bob", role: "editor" });
const show = (more: Partial<ApplicationsOfPage> = {}) => {
  const applications = {
    current: HARBOUR,
    list: vi.fn(async () => [HARBOUR, MEADOW]),
    open: vi.fn(async () => undefined),
    create: vi.fn(async () => undefined),
    rename: vi.fn(async (name: string) => ({ id: HARBOUR.id, name })),
    ...more,
  };
  render(<ApplicationsMenu applications={applications} />);
  fireEvent.keyDown(screen.getByRole("button", { name: /^Application / }), { key: "Enter" });
  return applications;
};

it("lists them with whose they are and when they were open, and opens another", async () => {
  const applications = show();
  const meadow = await screen.findByRole("menuitem", { name: /Bright Meadow/ });
  expect(meadow.textContent).toContain("bob's · Opened 3 hours ago");
  const harbour = screen.getByRole("menuitem", { name: /Quiet Harbour/ });
  expect(harbour.getAttribute("aria-current")).toBe("page");
  fireEvent.click(meadow);
  expect(applications.open).toHaveBeenCalledWith(MEADOW);
});

it("the one that is open stays; a new one is asked for once", async () => {
  const applications = show();
  fireEvent.click(await screen.findByRole("menuitem", { name: /Quiet Harbour/ }));
  expect(applications.open).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole("button", { name: /^Application / }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "New Application" }));
  expect(applications.create).toHaveBeenCalledTimes(1);
});

it("its owner gives it another name, and a refusal is told where it was typed", async () => {
  const rename = vi
    .fn<ApplicationsOfPage["rename"]>()
    .mockRejectedValueOnce(new Error("Not now"))
    .mockResolvedValueOnce({ id: HARBOUR.id, name: "Thesis" });
  show({ rename });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Rename…" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Thesis" } });
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Not now");
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("button", { name: /^Application Thesis/ })).toBeTruthy();
});

it("somebody it is shared with can't rename it; a list that fails says why", async () => {
  show({ current: MEADOW });
  await screen.findByRole("menuitem", { name: /Quiet Harbour/ });
  expect(screen.queryByRole("menuitem", { name: "Rename…" })).toBeNull();
  cleanup();
  show({ list: async () => Promise.reject(new Error("The server does not answer")) });
  expect((await screen.findByRole("alert")).textContent).toBe("The server does not answer");
});
