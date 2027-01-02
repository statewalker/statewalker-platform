// @vitest-environment jsdom
// The outside services of a chat, over its composer: none at first, each given and taken back with
// the assistant's command.

import { GiveConnections } from "@statewalker/fragment.assistant/api";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Connections } from "../client/connections.js";

const labels = { connections: "Outside services", noConnections: "No outside services" };
const shop = { id: "github-shop", title: "Issues of shop", about: "GitHub, repo shop" };
const wiki = { id: "wiki", title: "Wiki", about: "wiki.example.com" };
afterEach(cleanup);

it("has none until one is given; a refusal is told", async () => {
  const run = vi.fn(async () => {
    throw new Error("refused");
  });
  const connections = [shop, wiki].map((c) => ({ ...c, given: false }));
  render(<Connections thread="t1" connections={connections} labels={labels} run={run as never} />);
  const button = screen.getByRole("button");
  expect(button.textContent).toContain("No outside services");
  fireEvent.click(button);
  fireEvent.click(await screen.findByLabelText(/Issues of shop/));
  const args = { thread: "t1", ids: [shop.id], give: true };
  expect(run).toHaveBeenCalledWith(GiveConnections.id, args);
  expect((await screen.findByRole("alert")).textContent).toBe("refused");
});

it("names those it has, and takes one back", async () => {
  const run = vi.fn(async () => ({}));
  const connections = [
    { ...shop, given: true },
    { ...wiki, given: false },
  ];
  render(<Connections thread="" connections={connections} labels={labels} run={run as never} />);
  expect(screen.getByRole("button").textContent).toContain("Issues of shop");
  fireEvent.click(screen.getByRole("button"));
  const box = (await screen.findByLabelText(/Issues of shop/)) as HTMLInputElement;
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  expect(run).toHaveBeenCalledWith(GiveConnections.id, { ids: [shop.id], give: false });
  await waitFor(() => expect(box.disabled).toBe(false));
});
