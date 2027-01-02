// The workbench's notifications as toasts: a notification's actions are its buttons, each running
// its command as a menu item does (notes' Undo, statewalker/statewalker-root#831 N3b).

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PAGE, Toasts, WorkbenchDialog } from "../../src/shell/workbench.js";

afterEach(cleanup);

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

it("draws a member's own notifications (their dialogs view, #415) through the workbench's toaster", async () => {
  const run = vi.fn(async () => ({ ok: true }));
  const listeners = new Set<(id: string) => void>();
  // biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
  let model: any = { dialog: null, notifications: [] };
  const client = {
    model: () => model,
    run,
    onChange: (l: (id: string) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  } as never;
  render(
    <>
      <Toasts notes={[]} run={vi.fn()} dismiss={vi.fn()} />
      <WorkbenchDialog
        {...({ client, surfaceId: "workbench-dialogs-bob" } as unknown as ComponentProps)}
      />
    </>,
  );
  model = {
    dialog: null,
    notifications: [
      {
        id: "note-7",
        level: "error",
        message: "Upper case: the build failed (1 error)",
        actions: [{ label: "Problems", command: "org.statewalker.build/show-problems" }],
      },
    ],
  };
  await act(async () => {
    for (const l of listeners) l("workbench-dialogs-bob");
  });
  expect(await screen.findByText("Upper case: the build failed (1 error)")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Problems" }));
  // its button runs on the member's own view, as them, and closes it there
  expect(run).toHaveBeenCalledWith("workbench-dialogs-bob", {
    name: "run",
    context: { page: PAGE, command: "org.statewalker.build/show-problems", args: {} },
  });
  await vi.waitFor(() =>
    expect(run).toHaveBeenCalledWith("workbench-dialogs-bob", {
      name: "dismiss",
      context: { id: "note-7" },
    }),
  );
});

it("takes away the toast of what is over, and leaves the others", async () => {
  const note = (id: string, message: string) => ({ id, at: 5, level: "info", message });
  const working = note("note-1", "Working on the PDF…");
  const made = note("note-2", "signed.pdf is made");
  // biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
  let model: any = { dialog: null, notifications: [] };
  const listeners = new Set<(id: string) => void>();
  const client = {
    model: () => model,
    run: vi.fn(async () => ({ ok: true })),
    onChange: (l: (id: string) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  } as never;
  render(
    <>
      <Toasts notes={[]} run={vi.fn()} dismiss={vi.fn()} />
      <WorkbenchDialog
        {...({ client, surfaceId: "workbench-dialogs-eve" } as unknown as ComponentProps)}
      />
    </>,
  );
  const show = async (its: object) => {
    model = { dialog: null, ...its };
    await act(async () => {
      for (const l of listeners) l("workbench-dialogs-eve");
    });
  };
  await show({ notifications: [working] });
  expect(await screen.findByText(working.message)).toBeTruthy();
  await show({ notifications: [made], withdrawn: ["note-1@5"] });
  expect(await screen.findByText(made.message)).toBeTruthy();
  await vi.waitFor(() => expect(screen.queryByText(working.message)).toBeNull());
});
