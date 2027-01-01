// The settings: a page for each group, listed with its icon in two parts, and a search over all.

import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SettingsDialog } from "../../src/shell/settings-dialog.js";

afterEach(cleanup);

const setting = (key: string, group: string, title: string, more: object = {}) => ({
  key,
  group,
  title,
  type: "boolean",
  default: false,
  user: null,
  workspace: null,
  ...more,
});
const MODEL = {
  groups: [
    { id: "look", title: "Look", icon: "palette", section: "options", description: "How it looks" },
    { id: "files", title: "Files", section: "options" },
    { id: "files.tree", title: "Tree", parent: "files", icon: "folder-tree" },
    { id: "git", title: "Git" },
    { id: "model", title: "Model", icon: "bot" },
    { id: "agents-model", title: "Everyone's model", icon: "bot", everyone: true },
    { id: "policy", title: "Agents", icon: "bot" },
    { id: "policy.git", title: "Git", parent: "policy" },
    { id: "policy.shell", title: "Shell", parent: "policy" },
  ],
  settings: [
    setting("w/dark", "look", "Dark"),
    setting("e/hidden", "files.tree", "Hidden files", {
      description: "Show them",
      user: true,
      lacks: "No files here",
    }),
    setting("g/save", "git", "Checkpoints", { workspace: true }),
    setting("m/model", "model", "Model", {
      type: "string",
      default: "",
      scope: "user",
      workspace: "theirs",
    }),
    setting("o/model", "agents-model", "The model", { type: "string", scope: "user" }),
    setting("a/git", "policy.git", "Commit"),
    setting("a/shell", "policy.shell", "Run"),
  ],
  pages: [{ command: "s3/show", title: "S3 Storages…" }],
};

function dialog() {
  const act = vi.fn();
  const client = {
    model: () => MODEL,
    surface: () => undefined,
    onChange: () => () => undefined,
    subscribe: () => () => undefined,
    run: act,
  };
  render(<SettingsDialog {...({ client, surfaceId: "settings" } as never as ComponentProps)} />);
  const list = screen.getByRole("navigation", { name: "Settings groups" });
  return { act, list };
}

it("lists the groups with something to show, each with an icon, in two parts", () => {
  const { list } = dialog();
  const part = (name: string) =>
    within(within(list).getByRole("region", { name }))
      .getAllByRole("button")
      .map((b) => [b.textContent, b.querySelector("svg")?.getAttribute("data-icon")]);
  expect(part("Options")).toEqual([["Look", "palette"]]);
  expect(part("Features")).toEqual([
    ["Tree", "folder-tree"],
    ["Git", "settings"],
    ["Model", "bot"],
    ["Everyone's model", "bot"],
    // one page for all that agents may do: its groups have no icon of their own
    ["Agents", "bot"],
    ["S3 Storages…", "app-window"],
  ]);
});

it("shows one group at a time, under its parent's name", () => {
  const { list } = dialog();
  expect(screen.getByText("How it looks")).toBeTruthy();
  expect(screen.queryByText("Hidden files")).toBeNull();
  fireEvent.click(within(list).getByRole("button", { name: "Tree" }));
  expect(screen.getByRole("heading", { name: "Files › Tree" })).toBeTruthy();
  expect(screen.getByText("You have your own too, which this one replaces here")).toBeTruthy();
  // what the application lacks for it (platform#1109)
  expect(screen.getByText("No files here")).toBeTruthy();
  expect(screen.queryByText("Dark")).toBeNull();
  expect(screen.getByRole("switch", { name: "Hidden files" }).getAttribute("aria-checked")).toBe(
    "true",
  );
});

it("searches every group, and Enter opens the first one found", () => {
  dialog();
  const search = screen.getByRole("textbox", { name: "Search settings" });
  fireEvent.change(search, { target: { value: "show them" } });
  expect(screen.getByText("1 found")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Files › Tree" })).toBeTruthy();
  expect(screen.queryByRole("switch", { name: "Checkpoints" })).toBeNull();
  fireEvent.keyDown(search, { key: "Enter" });
  expect((search as HTMLInputElement).value).toBe("");
  expect(screen.getByRole("switch", { name: "Hidden files" })).toBeTruthy();
  fireEvent.change(search, { target: { value: "nothing like it" } });
  expect(screen.getByText("No settings found")).toBeTruthy();
});

it("sets and resets in the scope on show", () => {
  const { act, list } = dialog();
  fireEvent.click(within(list).getByRole("button", { name: "Git" }));
  fireEvent.click(screen.getByRole("switch", { name: "Checkpoints" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset Checkpoints" }));
  const sent = JSON.stringify(act.mock.calls);
  expect(sent).toContain('{"key":"g/save","value":false,"scope":"workspace"}');
  expect(sent).toContain('{"key":"g/save","value":null,"scope":"workspace"}');
});

it("a setting read from the user's own alone is set there, and offers no value for the workspace (#919)", () => {
  const { act, list } = dialog();
  fireEvent.click(within(list).getByRole("button", { name: "Model" }));
  expect(screen.queryByRole("tab", { name: "For everyone here" })).toBeNull();
  screen.getByText("Your own settings");
  // the workspace's value is not used: nothing says that it wins
  expect(screen.queryByText(/that wins/)).toBeNull();
  const field = screen.getByRole<HTMLInputElement>("textbox", { name: "Model" });
  expect(field.value).toBe("");
  fireEvent.change(field, { target: { value: "m-1" } });
  fireEvent.blur(field);
  expect(act).toHaveBeenCalledWith(
    "settings",
    expect.objectContaining({
      name: "set",
      context: { key: "m/model", value: "m-1", scope: "user" },
    }),
  );
});

it("closes by itself where the application came to, moved from this dialog", () => {
  sessionStorage.setItem("statewalker:came", "1");
  const run = vi.fn(async () => undefined);
  const client = {
    model: () => MODEL,
    surface: () => undefined,
    onChange: () => () => undefined,
    subscribe: () => () => undefined,
    run,
  };
  render(<SettingsDialog {...({ client, surfaceId: "settings" } as never as ComponentProps)} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(run).toHaveBeenCalledTimes(1);
  cleanup();
  render(<SettingsDialog {...({ client, surfaceId: "settings" } as never as ComponentProps)} />);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

it("options are a person's own at first, a feature's settings everyone's, and each scope is explained (#965)", () => {
  const { act, list } = dialog();
  const chosen = () => screen.getByRole("tab", { selected: true }).textContent;
  fireEvent.click(within(list).getByRole("button", { name: "Look" }));
  expect(chosen()).toBe("For me");
  screen.getByText("Yours alone, in every workspace of yours.");
  fireEvent.click(screen.getByRole("switch", { name: "Dark" }));
  expect(JSON.stringify(act.mock.calls)).toContain('"key":"w/dark","value":true,"scope":"user"');
  fireEvent.click(within(list).getByRole("button", { name: "Git" }));
  expect(chosen()).toBe("For everyone here");
  screen.getByText("For all who work in this workspace.");
});

it("finds a page of its own by its words, and opens it", () => {
  MODEL.pages.push({
    command: "fragments/show",
    title: "Fragments",
    keywords: ["feature"],
  } as never);
  const { act } = dialog();
  const search = screen.getByRole("textbox", { name: "Search settings" });
  fireEvent.change(search, { target: { value: "Feature" } });
  expect(screen.queryByText("No settings found")).toBeNull();
  expect(screen.getByText("1 found")).toBeTruthy();
  fireEvent.keyDown(search, { key: "Enter" });
  expect(JSON.stringify(act.mock.calls)).toContain("fragments/show");
  MODEL.pages.pop();
});

it("what the owner sets for everyone is not called one's own (#1113)", () => {
  const { list } = dialog();
  fireEvent.click(within(list).getByRole("button", { name: "Everyone's model" }));
  expect(screen.queryByText("Your own settings")).toBeNull();
  expect(screen.getByText("The owner sets this for everyone here")).toBeTruthy();
});
