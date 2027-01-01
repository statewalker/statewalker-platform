// @vitest-environment jsdom
// The start page's client half: a sentence is sent with the template that was chosen; an example
// fills the field; where no agent answers it says why, and the way without one stays open.

import { NewProject } from "@statewalker/fragment.build/api";
import { Ready } from "@statewalker/fragment.chat/api";
import { ShowSettings } from "@statewalker/system.workbench/api";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { activate, StartPanel, start } from "../client/client.js";
import { Make, START_PANEL, startView } from "../src/api.js";
import type { StartModel } from "../src/start.js";

afterEach(cleanup);

const model: StartModel = {
  templates: [
    { id: "a/dashboard", title: "Dashboard", description: "numbers" },
    { id: "b/app", title: "App", description: "a page" },
  ],
  usual: "b/app",
  examples: ["A list of errands", "A habit tracker"],
  labels: {
    title: "What do you want to make?",
    placeholder: "Say it",
    send: "Make it",
    making: "Making…",
    template: "Starts from",
    examples: "For example",
    choose: "Choose a model",
    own: "New Project…",
    ownWhy: "Or:",
  },
};

function panel(answers: Record<string, () => Promise<unknown>> = {}) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation((() => model) as never);
  const run = vi.fn(
    (id: string, _args?: object) =>
      answers[id]?.() ?? Promise.resolve(id === Ready.id ? { why: "", settings: false } : {}),
  );
  start({ run } as never);
  const props = { client, surfaceId: startView("alice"), props: {}, node: {} };
  render(<StartPanel {...(props as unknown as ComponentProps)} />);
  const calls = (command: { id: string }) =>
    run.mock.calls.filter(([id]) => id === command.id).map(([, args]) => args);
  return { calls, field: screen.getByRole("textbox", { name: model.labels.title }) };
}

it("is the client half's component", () => {
  const component = vi.fn();
  activate({ component } as never);
  expect(component).toHaveBeenCalledWith(START_PANEL, StartPanel);
});

it("sends the sentence once, with the template chosen; what failed stays to be corrected", async () => {
  let fail = (_: Error) => {};
  const { calls, field } = panel({
    [Make.id]: () =>
      new Promise((_, no) => {
        fail = no;
      }),
  });
  const send = screen.getByRole("button", { name: "Make it" });
  expect(send).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "A list of errands" }));
  expect(field).toHaveProperty("value", "A list of errands");
  expect(document.activeElement).toBe(field);
  // a new line is not the end, nor is what an input method confirms
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  fireEvent.keyDown(field, { key: "Enter", isComposing: true });
  expect(calls(Make)).toEqual([]);
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.keyDown(field, { key: "Enter" });
  await screen.findByText("Making…");
  expect(calls(Make)).toEqual([{ text: "A list of errands" }]);
  await act(async () => fail(new Error("No room")));
  expect((await screen.findByRole("alert")).textContent).toBe("No room");
  expect(field).toHaveProperty("value", "A list of errands");
  const from = screen.getByRole("combobox", { name: "Starts from" });
  expect(from).toHaveProperty("value", "b/app");
  fireEvent.change(from, { target: { value: "a/dashboard" } });
  fireEvent.click(send);
  expect(calls(Make)[1]).toEqual({ text: "A list of errands", template: "a/dashboard" });
});

it("says why no agent answers, opens the settings, and looks again when one is back", async () => {
  let why = "No model is chosen.";
  const { calls, field } = panel({
    [Ready.id]: async () => ({ why, settings: !!why }),
  });
  await screen.findByText("No model is chosen.");
  fireEvent.change(field, { target: { value: "A clock" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(calls(Make)).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Choose a model" }));
  expect(calls(ShowSettings)).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "New Project…" }));
  expect(calls(NewProject)).toEqual([{}]);
  why = "";
  fireEvent.focusIn(field);
  await waitFor(() => expect(screen.queryByText("No model is chosen.")).toBeNull());
  fireEvent.keyDown(field, { key: "Enter" });
  expect(calls(Make)).toEqual([{ text: "A clock" }]);
});
