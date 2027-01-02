// @vitest-environment jsdom
// What the agent read for an answer, under it: its files and what outside services answered; then of
// the whole chat.

import { ListReads } from "@statewalker/fragment.assistant/api";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Used } from "../client/used.js";

const labels = { used: "What it read: {count}", usedAll: "Whole chat", usedHere: "This answer" };
afterEach(cleanup);

it("lists them once it is opened, an issue with its page", async () => {
  const run = vi.fn(async (_id: string, _args: object) => ({
    reads: [
      { at: 1, turn: 5, title: "/notes/a.md", uri: "resource://notes/a.md" },
      {
        at: 2,
        turn: 5,
        title: "List issues",
        by: "Issues of shop",
        about: "state: open",
        items: [{ title: "#12 The cart", link: "https://git.example/12" }, { title: "#15 Prices" }],
      },
    ],
  }));
  render(<Used thread="t1" turn={5} count={2} labels={labels} run={run as never} />);
  expect(run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "What it read: 2" }));
  const link = await screen.findByRole("link", { name: "#12 The cart" });
  expect(link.getAttribute("href")).toBe("https://git.example/12");
  expect(link.getAttribute("rel")).toContain("noopener");
  expect(screen.getByRole("button", { name: "/notes/a.md" })).toBeTruthy();
  expect(run).toHaveBeenLastCalledWith(ListReads.id, { thread: "t1", turn: 5 });
  fireEvent.click(screen.getByRole("button", { name: "Whole chat" }));
  await screen.findByRole("button", { name: "This answer" });
  expect(run).toHaveBeenLastCalledWith(ListReads.id, { thread: "t1" });
});

it("says why it can't", async () => {
  const run = async () => {
    throw new Error("gone");
  };
  render(<Used thread="" turn={5} count={1} labels={labels} run={run as never} />);
  fireEvent.click(screen.getByRole("button"));
  expect((await screen.findByRole("alert")).textContent).toBe("gone");
});
