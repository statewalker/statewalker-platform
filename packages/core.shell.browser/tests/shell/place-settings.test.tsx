// The settings' "Where this application runs" group: what stays behind is told before the move,
// a refusal is told instead of it, and only one's own application is offered it.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MovedAway, PlaceSettings } from "../../src/shell/place-settings.js";

afterEach(cleanup);
type Place = NonNullable<ComponentProps<typeof PlaceSettings>["place"]>;
const DEPARTURE = {
  moveId: "m",
  runtime: "bob/notes",
  to: "https://notes.test",
  state: "gone",
  at: "",
} as const;
const place = (more: Partial<Place> = {}): Place => ({
  here: true,
  owner: () => "bob",
  elsewhere: async () => ({ host: "notes.test", name: "bob" }),
  ask: async () => ({ ok: true, reasons: [] }),
  move: vi.fn(async () => ({ ok: true as const, departure: DEPARTURE })),
  link: () => "/?runtime=bob/notes",
  ...more,
});

it("moves the application, and goes where it went", async () => {
  const at = place();
  const go = vi.fn();
  render(<PlaceSettings place={at} go={go} />);
  fireEvent.click(await screen.findByRole("button", { name: "Move to notes.test" }));
  await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/?runtime=bob/notes"));
  expect(at.move).toHaveBeenCalledWith(false);
});

it("tells what stays behind, and moves without it once asked so", async () => {
  const reasons = [
    { kind: "storage" as const, message: "disk is of this computer", optional: true as const },
  ];
  const at = place({ ask: async () => ({ ok: false, reasons }) });
  render(<PlaceSettings place={at} go={vi.fn()} />);
  expect(await screen.findByText("disk is of this computer")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Without These/ }));
  await vi.waitFor(() => expect(at.move).toHaveBeenCalledWith(true));
});

it("offers no move that the server refuses, and says why", async () => {
  const reasons = [{ kind: "permission" as const, message: "It takes none from you" }];
  render(<PlaceSettings place={place({ ask: async () => ({ ok: false, reasons }) })} />);
  expect(await screen.findByText("It takes none from you")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("says why there is no move: no server, nobody signed in, another's name", async () => {
  for (const [found, text] of [
    [undefined, /has no server/],
    [{ host: "notes.test" }, /first sign in there/],
    [{ host: "notes.test", name: "eve" }, /you are “eve”/],
  ] as const) {
    render(<PlaceSettings place={place({ elsewhere: async () => found })} />);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
  }
});

it("a move that failed can be tried again", async () => {
  const at = place({ move: async () => Promise.reject(new Error("fetch failed")) });
  render(<PlaceSettings place={at} go={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button"));
  expect(await screen.findByText("fetch failed")).toBeTruthy();
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(false);
});

it("the page of an application that left says where it is", () => {
  render(<MovedAway departure={DEPARTURE} href="/there" />);
  expect(screen.getByText(/now runs on notes.test/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open It There" })).toBeTruthy();
});
