// The workbench's notifications as toasts: a notification's actions are its buttons, each running
// its command as a menu item does (notes' Undo, statewalker/statewalker-root#831 N3b).

import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Toasts } from "../src/workbench.js";

it("draws a notification's actions as buttons that run their command and close it", async () => {
  const run = vi.fn();
  const dismiss = vi.fn();
  const view = render(<Toasts notes={[]} run={run} dismiss={dismiss} />);
  const note = {
    id: "note-1",
    level: "info",
    message: "Note added: milk",
    actions: [{ label: "Undo", command: "org.statewalker.notes/remove", args: { id: "n1" } }],
  };
  await act(async () => view.rerender(<Toasts notes={[note]} run={run} dismiss={dismiss} />));
  const undo = await screen.findByRole("button", { name: "Undo" });
  fireEvent.click(undo);
  expect(run).toHaveBeenCalledWith({ command: "org.statewalker.notes/remove", args: { id: "n1" } });
  // the toast closes, for everyone
  await vi.waitFor(() => expect(dismiss).toHaveBeenCalledWith("note-1"));
});
