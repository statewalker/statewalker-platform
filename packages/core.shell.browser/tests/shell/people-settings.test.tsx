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

/** What a keeper sees of a host that counts and deletes. */
const day = 24 * 60 * 60 * 1000;
const full: HostPeople = {
  people: [
    { name: "ann", keeper: true, added, applications: 1, bytes: 1024, keys: [] },
    {
      ...{ name: "quiet-harbour-k3f9x2", visitor: true, added, applications: 2, bytes: 2048 },
      keys: [
        { key: "abcdefghijklmnopqrstuvwxyz", kind: "device", label: "Firefox on Linux" },
        { key: "zyxw", kind: "passkey", label: "Phone" },
      ],
    },
  ],
  invites: [],
  limits: { visitor: { applications: 3, storage: 200 * 1024 * 1024 }, person: {} },
};
const one = {
  ...{ id: "k3v9x0q2mz7a", name: "Royal Badger", owner: "quiet-harbour-k3f9x2", members: [] },
  ...{ used: added, bytes: 2048, requests: 7, modelTokens: 0 },
};
const host = (ask: string): HostPeople => ({
  ...full,
  ...(ask === "applications" ? { found: { applications: [one], total: 1, bytes: 2048 } } : {}),
  ...(ask === "clean-up"
    ? { idle: [{ name: "lost-otter-1", used: added - 100 * day, applications: 1, bytes: 9 }] }
    : {}),
});
const lastOf = (people: ReturnType<typeof show>, ask: string) =>
  people.mock.calls.filter(([a]) => a === ask).at(-1)?.[1];

it("finds people and applications by one word", async () => {
  const people = show(async (ask) => host(ask));
  expect(await screen.findByText("Royal Badger")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search people and applications"), {
    target: { value: "Firefox" },
  });
  expect(screen.queryByRole("button", { name: "Keys of ann" })).toBeNull();
  expect(screen.getByRole("button", { name: "Keys of quiet-harbour-k3f9x2" })).toBeTruthy();
  await waitFor(() => expect(lastOf(people, "applications")).toBe('{"search":"Firefox"}'));
});

it("deletes an application to be restored, or for good", async () => {
  const people = show(async (ask) => host(ask));
  const open = () => screen.getByRole("button", { name: "Delete the application Royal Badger…" });
  await screen.findByText("Royal Badger");
  fireEvent.click(open());
  expect(lastOf(people, "delete-application")).toBeUndefined();
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() =>
    expect(lastOf(people, "delete-application")).toBe('{"id":"k3v9x0q2mz7a","forGood":false}'),
  );
  await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull());
  fireEvent.click(open());
  fireEvent.click(screen.getByRole("button", { name: "Delete for Good" }));
  await waitFor(() =>
    expect(lastOf(people, "delete-application")).toBe('{"id":"k3v9x0q2mz7a","forGood":true}'),
  );
});

it("deletes a person, and one key of theirs, once asked", async () => {
  const people = show(async (ask) => host(ask));
  const name = "quiet-harbour-k3f9x2";
  fireEvent.click(await screen.findByRole("button", { name: `Keys of ${name}` }));
  fireEvent.click(screen.getAllByRole("button", { name: "Remove…" })[0] as HTMLElement);
  expect(screen.getByText(/“Firefox on Linux” no longer opens/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Remove the Key" }));
  await waitFor(() =>
    expect(lastOf(people, "remove-key")).toBe(
      JSON.stringify({ person: name, key: "abcdefghijklmnopqrstuvwxyz" }),
    ),
  );
  expect(screen.queryByRole("button", { name: "Delete ann…" })).toBeNull(); // herself
  fireEvent.click(screen.getByRole("button", { name: `Delete ${name}…` }));
  expect(screen.getByText(/nobody can bring them back/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Delete for Good" }));
  await waitFor(() => expect(lastOf(people, "delete-person")).toBe(name));
});

it("sets limits: an empty field is none", async () => {
  const people = show(async (ask) => host(ask));
  const storage = await screen.findByLabelText("Visitors: Storage (MB)");
  expect((storage as HTMLInputElement).value).toBe("200");
  const save = screen.getByRole("button", { name: "Save Limits" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(storage, { target: { value: "some" } });
  expect(screen.getByText("Type whole numbers, or nothing.")).toBeTruthy();
  expect(save.disabled).toBe(true);
  fireEvent.change(storage, { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("Everybody else: Applications"), {
    target: { value: "5" },
  });
  fireEvent.click(save);
  await waitFor(() =>
    expect(lastOf(people, "limits")).toBe(
      '{"visitor":{"applications":3},"person":{"applications":5}}',
    ),
  );
});

it("shows who a clean-up deletes before it does, and does it every night when told", async () => {
  const people = show(async (ask) => host(ask));
  fireEvent.click(await screen.findByRole("button", { name: "Show Who That Is" }));
  expect(await screen.findByText(/lost-otter-1/)).toBeTruthy();
  expect(lastOf(people, "clean-up")).toBe('{"days":90}');
  fireEvent.click(screen.getByRole("button", { name: "Delete for Good" }));
  await screen.findByText("Visitors deleted: 1.");
  expect(lastOf(people, "clean-up")).toBe('{"days":90,"now":true}');
  fireEvent.click(screen.getByRole("switch", { name: "Clean up every night" }));
  await waitFor(() => expect(lastOf(people, "clean-nightly")).toBe('{"days":90}'));
});
