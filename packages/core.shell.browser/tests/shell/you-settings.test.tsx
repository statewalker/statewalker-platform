// The settings' "You" group: who this browser signs in as, and signing it out.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { YouSettings, type YouSettingsProps } from "../../src/shell/you-settings.js";

afterEach(cleanup);
const login = async () => false;
const here = { key: "k1", label: "Chrome on Linux", here: true };
const phone = { key: "k2", label: "Safari on iPhone", seen: Date.now(), here: false };
/** A person whose only device is this one; `more` says otherwise. */
const someone = (more: Partial<NonNullable<YouSettingsProps["who"]>> = {}) => ({
  name: async () => "bob",
  forget: vi.fn(async () => {}),
  devices: async () => [here],
  removeDevice: vi.fn(async () => [here]),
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
  expect(screen.getByText(/the only key to “bob”/).textContent).toMatch(/shared with you again/);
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
  const who = someone({ devices: async () => [here, phone] });
  render(<YouSettings open={login} who={who} />);
  expect(await screen.findByText("(this browser)")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Remove Chrome on Linux" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove Safari on iPhone" }));
  expect(who.removeDevice).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Remove the Device" }));
  await vi.waitFor(() => expect(screen.queryByText("Safari on iPhone")).toBeNull());
  expect(who.removeDevice).toHaveBeenCalledWith("k2");
});

it("does not call a key the only one while another device is linked", async () => {
  render(<YouSettings open={login} who={someone({ devices: async () => [here, phone] })} />);
  await screen.findByText("Safari on iPhone");
  fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
  expect(screen.getByText(/link it from another of your devices/)).toBeTruthy();
  expect(screen.queryByText(/only key/)).toBeNull();
});

it("does not count a linked device that never signed in as another way in", async () => {
  const never = { key: "k3", label: "Firefox on Android", added: Date.now(), here: false };
  render(<YouSettings open={login} who={someone({ devices: async () => [here, never] })} />);
  await screen.findByText("Firefox on Android");
  fireEvent.click(screen.getByRole("button", { name: /Sign Out/ }));
  expect(screen.getByText(/the only key to “bob”/)).toBeTruthy();
});
