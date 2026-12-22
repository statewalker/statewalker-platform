// The vault dialog (statewalker/statewalker-root#831, N8): a password, with "Remember on this
// device with a passkey" where the browser can make one, and "Use Passkey" where this browser
// remembers one.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const prompts = vi.hoisted(() => {
  let current: unknown;
  const listeners = new Set<() => void>();
  return {
    show(p: unknown) {
      current = p;
      for (const l of listeners) l();
    },
    current: () => current,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
});
vi.mock("../../src/vault/index.js", () => ({ vaultPrompts: prompts }));
const { VaultDialog } = await import("../../src/shell/vault-dialog.js");
afterEach(() => {
  act(() => prompts.show(undefined));
  cleanup();
});

// Radix's Checkbox measures itself; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

it("unlocks with the passkey this browser remembers", async () => {
  const answer = vi.fn();
  render(<VaultDialog />);
  act(() => prompts.show({ create: false, passkey: true, canRemember: true, answer }));
  fireEvent.click(await screen.findByRole("button", { name: "Use Passkey" }));
  expect(answer).toHaveBeenCalledWith({ passkey: true });
});

it("gives the password, and asks to remember it with a passkey when ticked", async () => {
  const answer = vi.fn();
  render(<VaultDialog />);
  act(() => prompts.show({ create: true, passkey: false, canRemember: true, answer }));
  expect(screen.queryByRole("button", { name: "Use Passkey" })).toBeNull();
  fireEvent.change(await screen.findByLabelText("Vault password"), { target: { value: "pw" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /passkey/i }));
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  expect(answer).toHaveBeenCalledWith({ password: "pw", remember: true });
});

it("offers no passkey where the browser cannot make one", async () => {
  render(<VaultDialog />);
  act(() => prompts.show({ create: false, passkey: false, canRemember: false, answer: vi.fn() }));
  await screen.findByLabelText("Vault password");
  expect(screen.queryByRole("checkbox")).toBeNull();
});
