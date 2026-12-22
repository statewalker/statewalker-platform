// The connection in the header, and what the page says while the server does not answer.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LinkBadge, LinkBanner } from "../../src/shell/link.js";

afterEach(cleanup);

it("the header says how the connection stands", () => {
  const { rerender } = render(<LinkBadge state="connected" />);
  expect(screen.getByText("server · connected")).toBeTruthy();
  rerender(<LinkBadge state="connecting" />);
  expect(screen.getByText("server · connecting…")).toBeTruthy();
  rerender(<LinkBadge state="offline" />);
  expect(screen.getByText("server · offline")).toBeTruthy();
});

it("the banner is there only while the server is away, and tries again when asked", () => {
  const onRetry = vi.fn();
  const { rerender } = render(<LinkBanner state="connecting" onRetry={onRetry} />);
  expect(screen.queryByRole("status")).toBeNull();
  rerender(<LinkBanner state="offline" onRetry={onRetry} />);
  expect(screen.getByRole("status").textContent).toContain("changes can't be saved");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledOnce();
});
