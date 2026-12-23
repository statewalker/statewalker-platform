// The settings' "You" group: who this browser signs in as, and signing it out.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { YouSettings } from "../../src/shell/you-settings.js";

afterEach(cleanup);
const login = async () => false;

it("names the person, and signs out only once they confirm", async () => {
  const who = { name: async () => "bob", forget: vi.fn(async () => {}) };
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
  const who = { name: async () => "bob", forget: () => Promise.reject(new Error("disk")) };
  const restart = vi.fn();
  render(<YouSettings open={login} who={who} restart={restart} />);
  fireEvent.click(await screen.findByRole("button", { name: /Sign Out/ }));
  fireEvent.click(screen.getByRole("button", { name: "Delete the Key and Sign Out" }));
  expect(await screen.findByText("disk")).toBeTruthy();
  expect(restart).not.toHaveBeenCalled();
});

it("offers no sign-out where nobody signs in", async () => {
  const who = { name: async () => "bob", forget: vi.fn() };
  render(<YouSettings open={async () => true} who={who} />);
  expect(await screen.findByText(/Nobody signs in here/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
