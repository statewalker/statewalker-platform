// The settings' "People" group: what a keeper sees and does, and what anybody else is told.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { HostPeople } from "../../src/connection/index.js";
import { PeopleSettings } from "../../src/shell/people-settings.js";

afterEach(cleanup);
const login = async () => false;
const added = Date.now();
const all: HostPeople = {
  people: [
    { name: "ann", keeper: true, added, seen: added },
    { name: "bob", added },
  ],
  invites: [{ id: "i1", name: "cleo", by: "ann", expires: added + 1000 }],
};
const show = (people: (ask: string, about?: string) => Promise<HostPeople>) => {
  const asked = vi.fn(people);
  render(
    <PeopleSettings
      open={login}
      who={{ name: async () => "ann", people: asked as never }}
      linkOf={(name, invite) => `https://app.example/#invite=${name}.${invite}`}
    />,
  );
  return asked;
};

it("invites by a name, and shows the link to send", async () => {
  const people = show(async (ask) => (ask === "people" ? all : { ...all, invite: "t1" }));
  fireEvent.change(await screen.findByLabelText("Invite somebody"), { target: { value: " Dan " } });
  fireEvent.click(screen.getByRole("button", { name: "Make an Invite Link" }));
  await screen.findByText(/Send this link to dan/);
  expect(people).toHaveBeenLastCalledWith("invite-person", "dan");
  expect(document.body.innerHTML).toContain("https://app.example/#invite=dan.t1");
  fireEvent.click(screen.getByRole("button", { name: "End the invite of cleo" }));
  await waitFor(() => expect(people).toHaveBeenLastCalledWith("end-invite", "i1"));
});

it("asks before it blocks somebody, and offers no keeper to block themself", async () => {
  const people = show(async () => all);
  fireEvent.click(await screen.findByRole("button", { name: "Block bob…" }));
  expect(screen.getByText(/bob can no longer sign in/)).toBeTruthy();
  expect(people).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Block bob" }));
  await waitFor(() => expect(people).toHaveBeenLastCalledWith("block", "bob"));
  expect(screen.queryByRole("button", { name: "Block ann…" })).toBeNull();
  // she is the last keeper
  expect(screen.queryByRole("button", { name: "ann: no longer a keeper" })).toBeNull();
});

it("says why something was not done", async () => {
  const two = { ...all, people: all.people.map((p) => ({ ...p, keeper: true })) };
  show(async (ask) => {
    if (ask === "people") return two;
    throw new Error("The last keeper stays");
  });
  fireEvent.click(await screen.findByRole("button", { name: "ann: no longer a keeper" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove the Role" }));
  await screen.findByText("The last keeper stays");
});

it("shows nobody to who is no keeper", async () => {
  show(async () => {
    throw Object.assign(new Error("Only a keeper"), { status: 403 });
  });
  await screen.findByText(/Only the keepers of this server see its people/);
  expect(screen.queryByRole("button")).toBeNull();
});

it("trusts who came without an invite, once asked", async () => {
  const people = show(async () => ({
    ...all,
    people: [...all.people, { name: "quiet-harbour-4821", visitor: true, added }],
  }));
  expect(await screen.findByText(/came without an invite/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Trust bob…" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Trust quiet-harbour-4821…" }));
  expect(screen.getByText(/will run on this server/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Trust quiet-harbour-4821" }));
  await waitFor(() => expect(people).toHaveBeenLastCalledWith("trust", "quiet-harbour-4821"));
});
