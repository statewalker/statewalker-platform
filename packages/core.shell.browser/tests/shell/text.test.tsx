// A2UI's Text on the page: a long unbroken value (a share link, a peer id) wraps inside its panel
// instead of running past its edge (statewalker-platform#370), and CopyText shows a value meant to
// be copied with a Copy button.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { pageRegistry } from "../../src/index.js";

const context = { run: async () => undefined, content: {} } as never;
const draw = (type: string, props: Record<string, unknown>) => {
  const Component = pageRegistry(context).registry.get(type) as unknown as (p: {
    props: Record<string, unknown>;
    hints: object;
  }) => null;
  return render(<Component props={props} hints={{}} />);
};

it("lets a long unbroken Text break anywhere, so it wraps inside its panel", () => {
  const link = `httpeers://${"x".repeat(400)}`;
  draw("Text", { text: link, variant: "caption" });
  const text = screen.getByText(link);
  expect(text.closest(".\\[overflow-wrap\\:anywhere\\]")).not.toBeNull();
});

it("CopyText is a link too where it says that it opens, and only for an address", () => {
  draw("CopyText", { text: "https://a.example/", opens: true });
  expect(screen.getByRole("link").getAttribute("href")).toBe("https://a.example/");
  cleanup();
  draw("CopyText", { text: "javascript:alert(1)", opens: true });
  expect(screen.queryByRole("link")).toBeNull();
  cleanup();
  draw("CopyText", { text: "https://a.example/" });
  expect(screen.queryByRole("link")).toBeNull();
});

it("draws CopyText as its value, wrapping, and a Copy button that copies it", async () => {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  draw("CopyText", { text: "httpeers://abc#grant", label: "Share link" });
  const value = screen.getByText("httpeers://abc#grant");
  expect(value.className).toContain("[overflow-wrap:anywhere]");
  fireEvent.click(screen.getByRole("button", { name: "Copy Share link" }));
  expect(writeText).toHaveBeenCalledWith("httpeers://abc#grant");
  await screen.findByRole("button", { name: "Copied" });
});

it("draws CopyButton as a button with its label that copies its text in the click", async () => {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  draw("CopyButton", { text: "resource://notes/notes/todo.txt", label: "Copy Path" });
  fireEvent.click(screen.getByRole("button", { name: "Copy Path" }));
  expect(writeText).toHaveBeenCalledWith("resource://notes/notes/todo.txt");
  await screen.findByRole("button", { name: "Copied" });
});

it("a Heading with no text yet is none: nothing empty is read out", () => {
  draw("Heading", { text: "", level: 2 });
  expect(screen.queryByRole("heading")).toBeNull();
  cleanup();
  draw("Heading", { text: "Beds", level: 2 });
  expect(screen.getByRole("heading", { name: "Beds" })).toBeTruthy();
});
