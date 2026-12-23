// @vitest-environment jsdom
// The client half in jsdom: the invite's dialog (what it asks, the link once made, a refusal), and
// the Invitations view (what became of each, the search, the states, cancelling).

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { InvitationsPanel, InviteDialog } from "../client/client.js";
import type { Invitation } from "../src/api.js";
import { TEXTS } from "../src/texts.js";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
afterEach(cleanup);

const say = (key: string, params: Record<string, string> = {}) =>
  (TEXTS[key] ?? key).replace(/\{(\w+)\}/g, (m, n) => params[n] ?? m);

test("the dialog asks a name, a role and a time, then shows the link", async () => {
  const link = "https://app.example/?runtime=ann%2Fhome#invite=bob.abc";
  const make = vi.fn(async () => ({ id: "i1", name: "bob", expires: Date.now() + 1e8, link }));
  render(<InviteDialog say={say} make={make} onClose={() => {}} />);
  const submit = screen.getByRole("button", { name: "Make the link" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  const name = screen.getByLabelText("Their name here");
  fireEvent.change(name, { target: { value: "Bob Smith" } });
  expect(submit.disabled).toBe(true);
  fireEvent.change(name, { target: { value: " Bob " } });
  fireEvent.change(screen.getByLabelText("What they can do"), { target: { value: "editor" } });
  fireEvent.click(submit);
  await screen.findByText(link);
  expect(make).toHaveBeenCalledWith({ name: "bob", role: "editor", days: 7 });
  expect(screen.getByRole("img", { name: "The invite as a QR code" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Invite somebody else" }));
  expect(screen.queryByText(link)).toBeNull();
});

test("a refusal says why and keeps what was typed", async () => {
  const make = async () => {
    throw new Error('Somebody already uses the name "bob" here');
  };
  render(<InviteDialog say={say} make={make} onClose={() => {}} />);
  const name = screen.getByLabelText("Their name here") as HTMLInputElement;
  fireEvent.change(name, { target: { value: "bob" } });
  fireEvent.click(screen.getByRole("button", { name: "Make the link" }));
  await screen.findByText(/already uses/);
  expect(name.value).toBe("bob");
});

const DAY = 86_400_000;
const now = Date.now();
const one = (id: string, more: Partial<Invitation>): Invitation => ({
  id,
  name: id,
  role: "viewer",
  by: "ann",
  created: now - DAY,
  expires: now + DAY,
  state: "waiting",
  ...more,
});

test("the log tells what became of each, finds one, and cancels only one that waits", async () => {
  const client = new ClientStub("test");
  const invitations = [
    one("ines", { name: "ines" }),
    one("hugo", { state: "accepted", ended: now, by: "Zoé" }),
    one("marc", { state: "cancelled" }),
    one("old", {
      created: now - 60 * DAY,
      expires: now - 50 * DAY,
      ended: now - 50 * DAY,
      state: "expired",
    }),
  ];
  vi.spyOn(client, "model").mockReturnValue({ labels: TEXTS, invitations } as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: "s", props: {}, node: {} } as unknown as ComponentProps;
  render(<InvitationsPanel {...props} />);
  const names = () =>
    screen.getAllByRole("listitem").map((e) => e.querySelector("span")?.textContent);
  expect(names()).toEqual(["ines", "hugo", "marc"]); // the last 30 days
  expect(screen.getByText(/ann is not an owner any more/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Made in"), { target: { value: "0" } });
  expect(names()).toContain("old");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ZOE" } });
  expect(names()).toEqual(["hugo"]);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Waiting 1" }));
  expect(names()).toEqual(["ines"]);
  fireEvent.click(screen.getByRole("button", { name: "Cancel the invite" }));
  await waitFor(() => expect(run).toHaveBeenCalled());
  expect(run.mock.calls[0]?.[1]).toMatchObject({ name: "cancel", context: { id: "ines" } });
});
