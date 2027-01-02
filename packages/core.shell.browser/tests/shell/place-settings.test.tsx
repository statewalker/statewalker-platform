// The settings' "Where this application runs" group: what stays behind is told before the move,
// a refusal is told instead of it, and only one's own application is offered it.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MovedAway, PlaceSettings, TakenAway } from "../../src/shell/place-settings.js";

afterEach(cleanup);
type Place = NonNullable<ComponentProps<typeof PlaceSettings>["place"]>;
const NOTE = {
  moveId: "m",
  runtime: "bob/notes",
  to: "https://notes.test",
  state: "gone",
  at: "",
} as const;
const place = (more: Partial<Place> = {}): Place => ({
  here: true,
  owner: () => "bob",
  elsewhere: async () => ({ host: "notes.test", name: "bob", mine: true }),
  ask: async () => ({ ok: true, reasons: [] }),
  move: vi.fn(async () => ({ ok: true as const, note: NOTE })),
  link: () => "/?runtime=bob/notes",
  canTake: async () => true,
  take: vi.fn(async () => ({ ok: true as const, note: NOTE })),
  linkHere: () => "/?runtime=bob/notes&host=browser",
  signInLink: () => "/?host=server",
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

it("says why there is no move: no server, another's name", async () => {
  for (const [found, text] of [
    [undefined, /has no server/],
    [{ host: "notes.test", name: "eve" }, /you are “eve”/],
  ] as const) {
    render(<PlaceSettings place={place({ elsewhere: async () => found })} />);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
  }
});

it("who is not known there signs in first, or just moves it where anybody may come", async () => {
  const go = vi.fn();
  const ask = vi.fn();
  const at = { ask, elsewhere: async () => ({ host: "notes.test" }) };
  render(<PlaceSettings place={place(at)} go={go} />);
  fireEvent.click(await screen.findByRole("button", { name: "Sign In There" }));
  expect(go).toHaveBeenCalledWith("/?host=server");
  cleanup();
  const open = place({ ask, elsewhere: async () => ({ host: "notes.test", open: true }) });
  render(<PlaceSettings place={open} go={go} />);
  fireEvent.click(await screen.findByRole("button", { name: "Move to notes.test" }));
  await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/?runtime=bob/notes"));
  // nobody is made known there by looking
  expect(ask).not.toHaveBeenCalled();
});

it("a move that failed can be tried again", async () => {
  const at = place({ move: async () => Promise.reject(new Error("fetch failed")) });
  render(<PlaceSettings place={at} go={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button"));
  expect(await screen.findByText("fetch failed")).toBeTruthy();
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(false);
});

it("the page of an application that left says where it is", () => {
  render(<MovedAway note={NOTE} href="/there" />);
  expect(screen.getByText(/now runs on notes.test/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open It There" })).toBeTruthy();
});

it("the server's page takes the application into this browser, and goes there", async () => {
  const at = place({ here: false });
  const go = vi.fn();
  render(<PlaceSettings place={at} go={go} />);
  fireEvent.click(await screen.findByRole("button", { name: "Take Offline" }));
  await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/?runtime=bob/notes&host=browser"));
});

it("what stays on the server is told first, and left there once asked so", async () => {
  const reasons = [
    { kind: "storage" as const, message: "disk is of the server", optional: true as const },
  ];
  const take = vi.fn(async (without: boolean) =>
    without ? { ok: true as const, note: NOTE } : { ok: false as const, reasons },
  );
  const go = vi.fn();
  render(<PlaceSettings place={place({ here: false, take })} go={go} />);
  fireEvent.click(await screen.findByRole("button", { name: "Take Offline" }));
  expect(await screen.findByText("disk is of the server")).toBeTruthy();
  expect(go).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: /Without These/ }));
  await vi.waitFor(() => expect(go).toHaveBeenCalled());
});

it("a server that moves nothing, or another's application, offers nothing", async () => {
  const canTake = vi.fn(async () => false);
  render(<PlaceSettings place={place({ here: false, canTake })} />);
  await vi.waitFor(() => expect(canTake).toHaveBeenCalled());
  expect(screen.queryByRole("button")).toBeNull();
});

it("an application on loan is brought back, unless its server took its copy back or is away", async () => {
  const lent = { since: "2026-12-31T10:00:00Z" };
  const there = { host: "notes.test", name: "bob", mine: true };
  render(<PlaceSettings place={place({ elsewhere: async () => ({ ...there, lent }) })} />);
  expect(await screen.findByRole("button", { name: "Bring Back to notes.test" })).toBeTruthy();
  for (const [found, text] of [
    [{ ...there, lent: { ...lent, tookBack: "2026-12-31T11:00:00Z" } }, /took its own copy back/],
    [{ host: "notes.test", away: true as const, lent }, /does not answer now/],
  ] as const) {
    cleanup();
    render(<PlaceSettings place={place({ elsewhere: async () => found })} />);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  }
});

it("the server's page says who has the application, and takes it back only once confirmed", async () => {
  const away = { moveId: "m", to: "Firefox on Linux", at: "2026-12-31T10:00:00Z", by: "bob" };
  const takeBack = vi.fn(async () => {});
  const reload = vi.fn();
  const of = (isOurs: boolean) => ({ isOurs: () => isOurs, linkHere: () => "/", takeBack });
  render(<TakenAway away={away} place={of(true)} reload={reload} />);
  expect(screen.getByText(/offline in Firefox on Linux/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open It in This Browser" })).toBeTruthy();
  cleanup();
  render(<TakenAway away={away} place={of(false)} reload={reload} />);
  expect(screen.queryByRole("button", { name: "Open It in This Browser" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Take Back…" }));
  expect(takeBack).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Take Back the Copy" }));
  await vi.waitFor(() => expect(reload).toHaveBeenCalled());
});

it("work taken offline says whether the page is kept, and whether the browser may clear it", async () => {
  const elsewhere = async () => ({
    host: "notes.test",
    name: "bob",
    lent: { since: "2026-12-31T10:00:00Z" },
  });
  const keeping = {
    kept: async () => "keeping" as const,
    whenKept: () => new Promise<"yes">((r) => setTimeout(r, 50, "yes")),
    isProtected: async () => false,
  };
  render(<PlaceSettings place={place({ elsewhere })} keeping={keeping} />);
  expect(await screen.findByText(/Keeping this page/)).toBeTruthy();
  expect(await screen.findByText(/opens without a network too/)).toBeTruthy();
  expect(screen.getByText(/may clear the application/)).toBeTruthy();
});
