// A command's dialog as a form (statewalker/statewalker-root#1135): each kind of input, what is
// needed asked for before the answer, and a folder of the computer picked, its handle kept here.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const kept = new Map<string, { name: string }>();
vi.mock("@statewalker/core.host.browser", () => ({
  folderHandles: {
    get: async (key: string) => kept.get(key),
    keep: async (handle: { name: string }) => {
      const key = crypto.randomUUID();
      kept.set(key, handle);
      return key;
    },
  },
}));
const { DialogView } = await import("../../src/shell/dialog-form.js");

afterEach(() => {
  cleanup();
  kept.clear();
  delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
});

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

it("asks for what is needed before it answers; Cancel needs nothing", () => {
  const answer = vi.fn();
  render(
    <DialogView
      dialog={{
        title: "Mount",
        message: "About it",
        problem: "Account is needed",
        inputs: [
          { name: "account", label: "Account", required: true, help: "As you sign in" },
          { name: "fast", label: "Fast", type: "checkbox", value: true },
          {
            name: "size",
            label: "Size",
            type: "select",
            value: "s",
            options: [
              { value: "s", label: "Small" },
              { value: "l", label: "Large" },
            ],
          },
        ],
      }}
      answer={answer}
    />,
  );
  expect(screen.getByRole("alert").textContent).toBe("Account is needed");
  expect(screen.getByRole("combobox", { name: "Size" }).textContent).toBe("Small");
  const account = screen.getByLabelText("Account");
  expect(document.getElementById(account.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
    "As you sign in",
  );
  click("OK");
  expect(answer).not.toHaveBeenCalled();
  click("Cancel");
  expect(answer).toHaveBeenLastCalledWith("cancel", { account: "", fast: true, size: "s" });
  fireEvent.change(account, { target: { value: "ann" } });
  fireEvent.click(screen.getByLabelText("Fast"));
  click("OK");
  expect(answer).toHaveBeenLastCalledWith("ok", { account: "ann", fast: false, size: "s" });
});

it("picks a folder, keeps its handle here and gives its name to an empty field", async () => {
  Object.assign(window, { showDirectoryPicker: async () => ({ name: "Papers" }) });
  const answer = vi.fn();
  render(
    <DialogView
      dialog={{
        title: "Mount",
        inputs: [
          { name: "title", label: "Name" },
          { name: "handle", label: "Folder", type: "folder", required: true, names: "title" },
        ],
      }}
      answer={answer}
    />,
  );
  click("OK");
  expect(answer).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Choose a folder first");
  await act(async () => click("Folder: Choose a Folder…"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Papers");
  click("OK");
  const [[key]] = [...kept] as [[string, unknown]];
  expect(answer).toHaveBeenCalledWith("ok", { title: "Papers", handle: key });
});

it("says so where the browser opens no folder", () => {
  render(
    <DialogView
      dialog={{ title: "Mount", inputs: [{ name: "h", label: "Folder", type: "folder" }] }}
      answer={() => {}}
    />,
  );
  expect(screen.getByRole("alert").textContent).toMatch(/cannot open a folder/);
});

it("takes a text of several lines", () => {
  const answer = vi.fn();
  render(
    <DialogView
      dialog={{ title: "Keep", inputs: [{ name: "text", label: "Pasted", type: "multiline" }] }}
      answer={answer}
    />,
  );
  const text = screen.getByLabelText("Pasted");
  expect(text.tagName).toBe("TEXTAREA");
  fireEvent.change(text, { target: { value: "one\ntwo" } });
  click("OK");
  expect(answer).toHaveBeenLastCalledWith("ok", { text: "one\ntwo" });
});

it("shows the changes a yes would make, each line with its sign", () => {
  render(
    <DialogView
      dialog={{ title: "Allow?", changes: "a.docx\n\nPrices\n- three\n+ four" }}
      answer={vi.fn()}
    />,
  );
  const changes = screen.getByRole("region", { name: "Changes" });
  expect([...changes.children].map((line) => line.textContent)).toEqual([
    "a.docx",
    "",
    "Prices",
    "- three",
    "+ four",
  ]);
});

it("puts Cancel last, whatever the order it is given in", () => {
  render(
    <DialogView
      dialog={{
        title: "Restore?",
        choices: [
          { id: "cancel", label: "Cancel" },
          { id: "restore", label: "Restore", variant: "primary" },
        ],
      }}
      answer={vi.fn()}
    />,
  );
  const names = screen.getAllByRole("button").map((b) => b.textContent);
  expect(names.indexOf("Restore")).toBeLessThan(names.indexOf("Cancel"));
  expect(document.activeElement?.textContent).toBe("Restore");
});

it("gives the keys to Cancel where the answer can't be undone", () => {
  render(
    <DialogView
      dialog={{
        title: "Delete?",
        choices: [
          { id: "delete", label: "Delete", variant: "destructive" },
          { id: "cancel", label: "Cancel" },
        ],
      }}
      answer={vi.fn()}
    />,
  );
  expect(document.activeElement?.textContent).toBe("Cancel");
});

it("gives them to nothing in a question that interrupts: a space typed for a message answers nothing", () => {
  render(
    <DialogView
      dialog={{
        title: 'Allow "Write a File"?',
        interrupts: true,
        choices: [
          { id: "allow", label: "Allow", variant: "primary" },
          { id: "deny", label: "Deny" },
        ],
      }}
      answer={vi.fn()}
    />,
  );
  expect(document.activeElement).toBe(screen.getByRole("dialog"));
});

it("shows the words of a choice whose value is empty", () => {
  const options = [
    { value: "", label: "As the policy says" },
    { value: "ask", label: "Ask" },
  ];
  const inputs = [{ name: "reads", label: "Reading", type: "select" as const, value: "", options }];
  render(<DialogView dialog={{ title: "Connect", inputs }} answer={vi.fn()} />);
  expect(screen.getByRole("combobox", { name: "Reading" }).textContent).toBe("As the policy says");
});
