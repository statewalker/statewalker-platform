// @vitest-environment jsdom
// The help's client half: HelpPanel draws the contents, a page and what a search found; the pages
// shown before are a way back.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { activate, HelpPanel, pageHtml, start, withSubmenus } from "../client/client.js";
import { HELP_PANEL, helpView, ShowHelp } from "../src/api.js";
import type { HelpModel } from "../src/views.js";

// the menu bar of the page, as an application with submenus of its own has it
const menus = vi.hoisted(() => ({ paths: [] as { command: string; path: string[] }[] }));
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<object>()),
  menuPaths: () => menus.paths,
}));

const VIEW = helpView("alice");
afterEach(cleanup);

const labels = {
  search: "Search the help",
  contents: "Contents",
  back: "Back",
  vocabulary: "Vocabulary",
  commands: "Commands",
  inMenu: "{menu} menu",
  related: "Related",
  none: "Nothing found for “{query}”.",
};
const beds = { id: "g/beds", title: "Beds", summary: "A bed." };
const water = { id: "g/water", title: "Watering", summary: "Each morning." };
const contents: HelpModel = {
  contents: [{ id: "garden", title: "Garden", topics: [beds, water] }],
  vocabulary: [{ term: "Plant", definition: "It grows." }],
  topic: null,
  page: null,
  query: "",
  found: null,
  labels,
};
const page: HelpModel = {
  ...contents,
  topic: beds.id,
  page: {
    id: beds.id,
    title: "Beds",
    text: "A **bed**, see [watering](help:g/water).",
    commands: [{ command: "garden/new-bed", title: "New Bed…", menu: "File", key: "Ctrl+B" }],
    related: [water],
  },
};

function panel(first: HelpModel) {
  let model = first;
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation((() => model) as never);
  const run = vi.fn().mockResolvedValue({});
  start({ run } as never);
  const props = { client, surfaceId: VIEW, props: {}, node: {} } as unknown as ComponentProps;
  const view = render(<HelpPanel {...props} />);
  const show = (next: HelpModel) => {
    model = next;
    view.rerender(<HelpPanel {...props} />);
  };
  return { run, show };
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });

it("registers HelpPanel", () => {
  const component = vi.fn();
  activate({ component } as never);
  expect(component).toHaveBeenCalledWith(HELP_PANEL, HelpPanel);
});

it("shows the contents and the vocabulary; a page opens, and Back returns", () => {
  const { run, show } = panel(contents);
  expect(screen.getByRole("region", { name: "Garden" })).toBeTruthy();
  expect(screen.getByText("It grows.")).toBeTruthy();
  expect(button("Back").hasAttribute("disabled")).toBe(true);
  fireEvent.click(button(/^Beds/));
  expect(run).toHaveBeenLastCalledWith(ShowHelp.id, { topic: "g/beds" });
  show(page);
  expect(screen.getByRole("heading", { name: "Beds" })).toBeTruthy();
  expect(screen.getByText("File menu")).toBeTruthy();
  expect(screen.getByText("Ctrl+B")).toBeTruthy();
  // a link of the text
  fireEvent.click(screen.getByRole("link", { name: "watering" }));
  expect(run).toHaveBeenLastCalledWith(ShowHelp.id, { topic: "g/water" });
  fireEvent.click(button("Back"));
  expect(run).toHaveBeenLastCalledWith(ShowHelp.id, {});
  show(contents);
  expect(button("Back").hasAttribute("disabled")).toBe(true);
});

it("a summary in the contents names a menu's entry where this page has it", () => {
  menus.paths = [{ command: "garden/team", path: ["View", "Share", "Team"] }];
  const team = { id: "g/team", title: "Team", summary: "View › Team lists who is here." };
  panel({ ...contents, contents: [{ id: "garden", title: "Garden", topics: [team] }] });
  expect(screen.getByText("View › Share › Team lists who is here.")).toBeTruthy();
  menus.paths = [];
});

it("searches as one types; says when nothing is found", async () => {
  const { run, show } = panel(contents);
  const field = screen.getByRole("searchbox");
  fireEvent.change(field, { target: { value: "wat" } });
  fireEvent.change(field, { target: { value: "water" } });
  await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
  expect(run).toHaveBeenCalledWith(ShowHelp.id, { query: "water" });
  show({ ...contents, query: "water", found: { query: "water", topics: [water], terms: [] } });
  expect(screen.queryByRole("region", { name: "Garden" })).toBeNull();
  expect(button(/^Watering/)).toBeTruthy();
  show({ ...contents, query: "x$&", found: { query: "x$&", topics: [], terms: [] } });
  expect(screen.getByRole("status").textContent).toBe("Nothing found for “x$&”.");
});

it("a page's text is escaped, and only help links are links", () => {
  const html = pageHtml('<img src=x onerror=alert(1)> [a](help:b/c) [d](https://e.f) [g](help:"x)');
  expect(html).not.toContain("<img");
  expect(html).toContain('data-topic="b/c"');
  expect(html.match(/<a /g)).toHaveLength(1);
});

it("the keys go to the page that opened, not to one opened while another view has them", () => {
  const { show } = panel(contents);
  const topic = button(/^Beds/);
  topic.focus();
  show(page);
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Beds" }));
  cleanup();
  const other = panel(contents);
  const elsewhere = document.body.appendChild(document.createElement("button"));
  elsewhere.focus();
  other.show(page);
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
});

it("a page opens at its start, also in a window that scrolls around the view", () => {
  const { show } = panel(contents);
  const around = screen.getByRole("searchbox").closest("body > div") as HTMLElement;
  around.scrollTop = 300;
  show(page);
  expect(around.scrollTop).toBe(0);
  // the same page drawn again stays where its reader is
  around.scrollTop = 40;
  show({ ...page });
  expect(around.scrollTop).toBe(40);
});

it("a text names the submenu an entry is in, in this application", () => {
  const paths = [
    { command: "a", path: ["View", "Share", "Team"] },
    { command: "b", path: ["View", "Activity", "Run"] },
    { command: "c", path: ["View", "Activity", "Runs"] },
    { command: "d", path: ["View", "Share", "Sharing", "PeerShare Invite"] },
    { command: "e", path: ["View", "Chats"] },
  ];
  const told = (text: string) => withSubmenus(text, paths);
  expect(told("**View › Team** lists")).toBe("**View › Share › Team** lists");
  expect(told("In View › Runs, View › Run.")).toBe(
    "In View › Activity › Runs, View › Activity › Run.",
  );
  expect(told("View › **PeerShare Invite**")).toBe("View › Share › Sharing › **PeerShare Invite**");
  expect(told("View › Chats, View › Teams, Overview › Team")).toBe(
    "View › Chats, View › Teams, Overview › Team",
  );
  expect(withSubmenus("View › Team", [])).toBe("View › Team");
});
