// The settings' "Storage and use" group: what is held against the limit, and what each of the
// person's applications used in a month.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MonthOfUse } from "../../src/connection/index.js";
import { UseSettings } from "../../src/shell/use-settings.js";

afterEach(cleanup);
const MB = 1024 * 1024;
const month = new Date().toISOString().slice(0, 7);
const counts = {
  ...{ requests: 1200, received: 2 * MB, sent: 3 * MB, minutes: 90 },
  ...{ rowsRead: 10, rowsWritten: 5, modelTokens: 4000 },
};
const use = (more: Partial<MonthOfUse> = {}): MonthOfUse => ({
  month,
  applications: [
    { id: "a", name: "Quiet Harbour", held: 150 * MB, bytes: 150 * MB, ...counts },
    { id: "b", bytes: MB, ...counts },
  ],
  days: [],
  bytes: 150 * MB,
  ...more,
});

it("shows the storage against the limit, the sums, and each application", async () => {
  render(<UseSettings read={async () => use({ limit: 200 * MB })} />);
  await screen.findByText("150 MB of 200 MB");
  expect(screen.getByText("Quiet Harbour").closest("tr")?.textContent).toContain("1.5 h");
  // one that is gone stays counted
  expect(screen.getByText("Deleted for good")).toBeTruthy();
  expect(screen.getByText("Requests", { selector: "dt" }).nextSibling?.textContent).toBe("2,400");
  expect(screen.queryByText(/Your storage is full/)).toBeNull();
});

it("says when the storage is full, and names no limit where there is none", async () => {
  render(<UseSettings read={async () => use({ limit: 100 * MB })} />);
  await screen.findByText(/Your storage is full/);
  cleanup();
  render(<UseSettings read={async () => use()} />);
  expect((await screen.findAllByText("150 MB")).length).toBe(2);
  expect(screen.queryByRole("progressbar")).toBeNull();
});

it("goes back month by month, not past this one", async () => {
  const read = vi.fn(async (asked: string) => use({ month: asked, applications: [] }));
  render(<UseSettings read={read} />);
  const next = (await screen.findByRole("button", { name: "Next month" })) as HTMLButtonElement;
  expect(next.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(String(read.mock.calls[1]?.[0]) < month).toBe(true);
  await vi.waitFor(() => expect(next.disabled).toBe(false));
  expect(screen.getByText("Nothing was used.")).toBeTruthy();
});
