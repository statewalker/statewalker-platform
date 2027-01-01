// The person's own look (statewalker/statewalker-root#1213): the theme as the system's while the page
// runs, a style and an accent where the application offers them, the colour that would make text
// unreadable drawn as another and said, and the last look kept in this browser.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyAppearance, startAppearance } from "../../src/shell/appearance.js";
import { AppearanceSettings } from "../../src/shell/appearance-settings.js";
import { applyBrand } from "../../src/shell/brand.js";

const BASE = new URL("http://page.test/build/");
const root = document.documentElement;
const look = () => document.head.querySelector("style[data-sw-look]")?.textContent ?? "";
const brand = {
  title: "Acme",
  accent: "#0f766e",
  personal: { styles: true, accent: true },
} as const;
const start = (of: Parameters<typeof startAppearance>[0] = brand) => {
  applyBrand(of, BASE);
  startAppearance(of, BASE, "alice/acme");
};

let heard: (() => void) | undefined;
let system = false;
vi.stubGlobal("matchMedia", () => ({
  get matches() {
    return system;
  },
  addEventListener: (_: string, hear: () => void) => {
    heard = hear;
  },
}));

beforeEach(() => {
  localStorage.clear();
  system = false;
});
afterEach(() => {
  cleanup();
  root.classList.remove("dark");
});

it("draws the theme, the system's as it changes", () => {
  start();
  applyAppearance({ theme: "dark" });
  expect(root.classList.contains("dark")).toBe(true);
  applyAppearance({ theme: "light" });
  system = true;
  heard?.();
  expect(root.classList.contains("dark")).toBe(false);
  applyAppearance({ theme: "system" });
  expect(root.classList.contains("dark")).toBe(true);
  system = false;
  heard?.();
  expect(root.classList.contains("dark")).toBe(false);
});

it("draws the style and the accent chosen; the name and the icon stay; goes back", () => {
  start();
  const icon = () => document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href;
  const before = [document.title, icon(), look()];
  applyAppearance({ theme: "light", style: "mono", accent: "" });
  expect(look()).toContain("--background: #ffffff");
  expect(root.getAttribute("data-sw-shape")).toContain("composer");
  expect([document.title, icon()]).toEqual(before.slice(0, 2));
  applyAppearance({ theme: "light", style: "mono", accent: "#6d3fd0" });
  expect(look()).toContain("--sw-brand-accent: #6d3fd0");
  expect(look()).not.toMatch(/--primary:/); // made from the accent
  applyAppearance({ theme: "light", style: "", accent: "" });
  expect(look()).toBe(before[2]);
  expect(root.hasAttribute("data-sw-shape")).toBe(false);
});

it("draws nothing the application does not offer, nor what is no colour", () => {
  start({ title: "Acme", accent: "#0f766e", personal: { styles: ["paper"] } });
  const before = look();
  applyAppearance({ theme: "light", style: "mono", accent: "#6d3fd0" });
  expect(look()).toBe(before);
  applyAppearance({ theme: "light", style: "paper" });
  expect(look()).toContain("#fdfcf9");
  start();
  applyAppearance({ theme: "light", accent: "red; } body { display: none" });
  expect(look()).toBe(before);
});

it("is drawn at once as this browser kept it", () => {
  start();
  applyAppearance({ theme: "dark", style: "ember", accent: "" });
  const ember = look();
  root.classList.remove("dark");
  start();
  expect(look()).toBe(ember);
  expect(root.classList.contains("dark")).toBe(true);
});

const MINE = "workbench-dialogs-bob";
function settings(look: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "surfaceIds").mockReturnValue(["workbench", MINE]);
  // the workspace's own is not what the member chose
  vi.spyOn(client, "model").mockImplementation(((id: string) =>
    id === MINE ? { look } : { style: "ember", accent: "#b3261e" }) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue({ accepted: true, seq: 1 });
  const props = { client, surfaceId: "appearance", props: {}, node: {} };
  return { run, view: render(<AppearanceSettings {...(props as unknown as ComponentProps)} />) };
}

it("offers the styles and colours, says which is chosen and that a colour is corrected", () => {
  start();
  const { run } = settings({ style: "paper", accent: "#ffe000" });
  const pressed = (name: string) =>
    screen.getByRole("button", { name }).getAttribute("aria-pressed");
  expect(pressed("Paper")).toBe("true");
  expect(pressed("Acme’s own")).toBe("false");
  expect(screen.getByRole("status").textContent).toContain("Drawn darker");
  fireEvent.click(screen.getByRole("button", { name: "Mono" }));
  fireEvent.click(screen.getByRole("button", { name: "Teal" }));
  fireEvent.click(screen.getByRole("button", { name: "The style’s" }));
  const other = screen.getByLabelText("Another colour…");
  // each step of the picker is only shown; its `change` chooses, before the field is left
  fireEvent.input(other, { target: { value: "#123455" } });
  expect(run).toHaveBeenCalledTimes(3);
  fireEvent.change(other, { target: { value: "#123456" } });
  expect(run.mock.calls.map(([, action]) => (action as { context: object }).context)).toEqual([
    { key: "style", value: "mono" },
    { key: "accent", value: "#0f766e" },
    { key: "accent", value: "" },
    { key: "accent", value: "#123456" },
  ]);
});

it("in the dark says what the dark theme does to the colour", async () => {
  start();
  settings({ style: "", accent: "#1d5fd0" });
  expect(screen.queryByRole("status")).toBeNull();
  await act(async () => void root.classList.add("dark"));
  expect(screen.getByRole("status").textContent).toContain("Drawn lighter");
});

it("shows nothing where the application lets nobody choose", () => {
  start({ title: "Acme", accent: "#0f766e" });
  expect(settings({}).view.container.innerHTML).toBe("");
});
