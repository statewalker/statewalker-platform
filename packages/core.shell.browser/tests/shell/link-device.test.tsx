// Linking a device, both sides: the digits come before any yes, and every ending says what is so.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { DeviceLinkState } from "../../src/connection/person.js";
import { LinkDevice, NewDevice } from "../../src/shell/link-device.js";

afterEach(cleanup);
const LINK = "a".repeat(64);
const phone = { key: "k2", label: "Safari on iPhone" };
const comparing: DeviceLinkState = { state: "comparing", code: "123456", device: phone };
const refused = (status?: number) => Object.assign(new Error("No"), { status });

const keeper = (states: DeviceLinkState[]) => ({
  startLink: vi.fn(async () => ({ name: "bob", ticket: "t", link: LINK, expires: 0 })),
  linkState: vi.fn(async () => (states.length > 1 ? states.shift() : states[0]) as DeviceLinkState),
  answerLink: vi.fn(async () => ({ state: "linked" }) as DeviceLinkState),
});

it("shows the link, then the digits, and approves the device that opened it", async () => {
  const states: DeviceLinkState[] = [{ state: "waiting" }];
  const who = keeper(states);
  const onLinked = vi.fn();
  render(<LinkDevice who={who} onLinked={onLinked} onClose={() => {}} every={5} />);
  expect(await screen.findByText(new RegExp(`#device=bob.${LINK}`))).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Same Code/ })).toBeNull();
  states[0] = comparing;
  expect(await screen.findByText("123456")).toBeTruthy();
  expect(screen.queryByText(new RegExp(LINK))).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Same Code/ }));
  expect(await screen.findByText(/^Linked/)).toBeTruthy();
  expect(who.answerLink).toHaveBeenCalledWith(expect.objectContaining({ ticket: "t" }), true, "k2");
  // the words are on the page a moment before the effect that tells of them runs
  await vi.waitFor(() => expect(onLinked).toHaveBeenCalledOnce());
});

it("stays linked when a request asked before the answer comes back after it", async () => {
  const who = keeper([comparing]);
  let late = (_: DeviceLinkState) => {};
  render(<LinkDevice who={who} onLinked={() => {}} onClose={() => {}} every={5} />);
  const yes = await screen.findByRole("button", { name: /Same Code/ });
  who.linkState.mockImplementation(() => new Promise((done) => (late = done)));
  await vi.waitFor(() => expect(late.length).toBe(1));
  who.answerLink.mockImplementation(async () => {
    queueMicrotask(() => late(comparing));
    return { state: "linked" };
  });
  fireEvent.click(yes);
  expect(await screen.findByText(/^Linked/)).toBeTruthy();
  await new Promise((done) => setTimeout(done, 30));
  expect(screen.getByText(/^Linked/)).toBeTruthy();
});

it.each([
  ["taken", /another device opened the link/],
  ["declined", /said no/],
  ["expired", /no longer works/],
] as const)("says a link is %s, and makes a new one", async (state, text) => {
  const who = keeper([{ state }]);
  render(<LinkDevice who={who} onLinked={() => {}} onClose={() => {}} every={5} />);
  expect(await screen.findByText(text)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Make a New Link" }));
  await vi.waitFor(() => expect(who.startLink).toHaveBeenCalledTimes(2));
});

const side = { name: "bob", ticket: "m", link: LINK, key: {} as never };
const mover = (states: DeviceLinkState[]) => ({
  openLink: vi.fn(async () => side),
  linkState: keeper(states).linkState,
  answerLink: vi.fn(async () => ({ ...comparing, confirmed: true }) as DeviceLinkState),
  finishLink: vi.fn(async () => ({ name: "bob", token: "t" }) as never),
  leaveLink: vi.fn(async () => {}),
});
const given = { name: "bob", link: LINK };

it("opens the link only when asked to, and signs in once both said yes", async () => {
  const states = [comparing];
  const who = mover(states);
  const onSignedIn = vi.fn();
  render(<NewDevice given={given} who={who} onSignedIn={onSignedIn} every={5} />);
  expect(who.openLink).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.click(await screen.findByRole("button", { name: /Same Code/ }));
  await vi.waitFor(() => expect(who.answerLink).toHaveBeenCalledWith(side, true));
  expect(who.finishLink).not.toHaveBeenCalled();
  states[0] = { state: "linked" };
  await vi.waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce());
});

it("tries the same link again when the host is away, and no more once it is refused", async () => {
  const who = mover([comparing]);
  who.openLink.mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused(410));
  render(<NewDevice given={given} who={who} onSignedIn={() => {}} every={5} />);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await vi.waitFor(() => expect(who.openLink).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Continue" })).toBeNull());
  expect(screen.getByRole("alert")).toBeTruthy();
});

it("warns someone signed in under another name, who can stay", async () => {
  const onSignedIn = vi.fn();
  const current = { name: "carol", token: "t" } as never;
  render(
    <NewDevice given={given} current={current} who={mover([comparing])} onSignedIn={onSignedIn} />,
  );
  expect(screen.getByText(/You are signed in as carol here/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Stay signed in as carol/ }));
  expect(onSignedIn).toHaveBeenCalledWith(current);
});

it("goes on comparing after the page was loaded again; staying says no", async () => {
  const who = mover([comparing]);
  const current = { name: "carol", token: "t" } as never;
  render(
    <NewDevice
      given={{ name: "bob" }}
      resumed={side}
      current={current}
      who={who}
      onSignedIn={() => {}}
      every={5}
    />,
  );
  expect(await screen.findByRole("button", { name: /Same Code/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Stay signed in as carol/ }));
  expect(who.leaveLink).toHaveBeenCalledWith(side);
});
