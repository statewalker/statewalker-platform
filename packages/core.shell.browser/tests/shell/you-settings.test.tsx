// The settings' "You" group: who this browser signs in as, and signing it out.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { addedVisitor, type PersonDevice } from "../../src/connection/index.js";
import { PasskeyError } from "../../src/connection/passkey.js";
import { YouSettings, type YouSettingsProps } from "../../src/shell/you-settings.js";

afterEach(cleanup);
const login = async () => false;
const here = { key: "k1", label: "Chrome on Linux", here: true };
const phone = { key: "k2", label: "Safari on iPhone", seen: Date.now(), here: false };
const passkey = { id: "p1", label: "Chrome on Linux", added: Date.now() };
const only = (...devices: PersonDevice[]) => ({ devices, passkeys: [] });
/** A person whose only device is this one; `more` says otherwise. */
const someone = (more: Partial<NonNullable<YouSettingsProps["who"]>> = {}) => ({
  name: async () => "bob",
  forget: vi.fn(async () => {}),
  ways: async () => only(here),
  removeDevice: vi.fn(async () => only(here)),
  hasPasskeys: () => false,
  addPasskey: vi.fn(async () => ({ devices: [here], passkeys: [passkey] })),
  removePasskey: vi.fn(async () => only(here)),
  openWithPasskey: vi.fn(async () => ({ name: "ann", token: "t", added: "bob" })),
  startLink: vi.fn(),
  linkState: vi.fn(),
  answerLink: vi.fn(),
  ...more,
});

it("names the person, and signs out only once they confirm", async () => {
  const who = someone();
  const restart = vi.fn();
  render(<YouSettings open={login} who={who} restart={restart} />);
  expect(await screen.findByText("bob")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
  expect(screen.getByText(/the only key to “bob”/).textContent).toMatch(
    /what others shared with you stay/,
  );
  fireEvent.click(screen.getByRole("button", { name: "Stay Signed In" }));
  expect(who.forget).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
  fireEvent.click(screen.getByRole("button", { name: "Delete the Key and Sign Out" }));
  await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
  expect(who.forget).toHaveBeenCalledOnce();
});

it("stays signed in, and says why, when the browser refuses", async () => {
  const who = someone({ forget: () => Promise.reject(new Error("disk")) });
  const restart = vi.fn();
  render(<YouSettings open={login} who={who} restart={restart} />);
  fireEvent.click(await screen.findByRole("button", { name: /Sign Out/ }));
  fireEvent.click(screen.getByRole("button", { name: "Delete the Key and Sign Out" }));
  expect(await screen.findByText("disk")).toBeTruthy();
  expect(restart).not.toHaveBeenCalled();
});

it("offers no sign-out where nobody signs in", async () => {
  const who = someone();
  render(<YouSettings open={async () => true} who={who} />);
  expect(await screen.findByText(/Nobody signs in here/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("lists the devices, and removes another one once confirmed", async () => {
  const who = someone({ ways: async () => only(here, phone) });
  render(<YouSettings open={login} who={who} />);
  expect(await screen.findByText("(this browser)")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove Chrome on Linux" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove Safari on iPhone" }));
  expect(who.removeDevice).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Remove the Device" }));
  await vi.waitFor(() => expect(screen.queryByText("Safari on iPhone")).toBeNull());
  expect(who.removeDevice).toHaveBeenCalledWith("k2");
});

it("says when this browser is the only way in, and not once there is another", async () => {
  const { unmount } = render(<YouSettings open={login} who={someone()} />);
  expect(await screen.findByText(/Only this browser opens “bob”/)).toBeTruthy();
  unmount();
  render(<YouSettings open={login} who={someone({ ways: async () => only(here, phone) })} />);
  await screen.findByText("Safari on iPhone");
  expect(screen.queryByText(/Only this browser opens/)).toBeNull();
});

it("does not call a key the only one while another device is linked", async () => {
  render(<YouSettings open={login} who={someone({ ways: async () => only(here, phone) })} />);
  await screen.findByText("Safari on iPhone");
  fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
  expect(screen.getByText(/link it from another of your devices/)).toBeTruthy();
  expect(screen.queryByText(/only key/)).toBeNull();
});

it("does not count a linked device that never signed in as another way in", async () => {
  const never = { key: "k3", label: "Firefox on Android", added: Date.now(), here: false };
  render(<YouSettings open={login} who={someone({ ways: async () => only(here, never) })} />);
  await screen.findByText("Firefox on Android");
  fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
  expect(screen.getByText(/the only key to “bob”/)).toBeTruthy();
});

it("adds a passkey: this browser is then not the only way in", async () => {
  const who = someone({ hasPasskeys: () => true });
  render(<YouSettings open={login} who={who} />);
  await screen.findByText(/Only this browser opens/);
  fireEvent.click(screen.getByRole("button", { name: "Add a Passkey…" }));
  expect(await screen.findByText("Added in Chrome on Linux")).toBeTruthy();
  expect(screen.queryByText(/Only this browser opens/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
  expect(screen.getByText(/sign in with your passkey/)).toBeTruthy();
});

it("removes a passkey once confirmed, also where this browser can make none", async () => {
  const who = someone({ ways: async () => ({ devices: [here], passkeys: [passkey] }) });
  render(<YouSettings open={login} who={who} />);
  fireEvent.click(await screen.findByRole("button", { name: /Remove the passkey added in/ }));
  expect(who.removePasskey).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Remove the Passkey" }));
  await vi.waitFor(() => expect(screen.queryByText("Your passkeys")).toBeNull());
  expect(who.removePasskey).toHaveBeenCalledWith("p1");
  expect(screen.queryByRole("button", { name: "Add a Passkey…" })).toBeNull();
});

it("says so when no passkey was made", async () => {
  const addPasskey = () => Promise.reject(new PasskeyError("known"));
  render(<YouSettings open={login} who={someone({ hasPasskeys: () => true, addPasskey })} />);
  fireEvent.click(await screen.findByRole("button", { name: "Add a Passkey…" }));
  expect(await screen.findByText(/already has a passkey/)).toBeTruthy();
});

it("a visitor signs in as somebody they are here already, and the page tells what that added", async () => {
  sessionStorage.clear();
  const who = someone({ hasPasskeys: () => true });
  const restart = vi.fn();
  render(<YouSettings open={login} who={who} restart={restart} visiting={() => true} />);
  fireEvent.click(await screen.findByRole("button", { name: "Sign In with a Passkey" }));
  await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
  expect(addedVisitor()).toBe("bob");
  cleanup();
  // anybody else would leave their own name by it
  render(<YouSettings open={login} who={who} visiting={() => false} />);
  await screen.findByText("bob");
  expect(screen.queryByRole("button", { name: "Sign In with a Passkey" })).toBeNull();
});
