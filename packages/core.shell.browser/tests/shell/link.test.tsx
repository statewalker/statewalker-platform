// The connection in the header, and what the page says while the server does not answer.

import { Toaster } from "@statewalker/core.ui.view-shadcn";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { LinkState } from "../../src/connection/index.js";
import { LinkBadge, LinkToast } from "../../src/shell/link.js";

afterEach(cleanup);

it("the header says how the connection stands", () => {
  const { rerender } = render(<LinkBadge state="connected" />);
  expect(screen.getByText("server · connected")).toBeTruthy();
  rerender(<LinkBadge state="connecting" />);
  expect(screen.getByText("server · connecting…")).toBeTruthy();
  rerender(<LinkBadge state="offline" />);
  expect(screen.getByText("server · offline")).toBeTruthy();
});

it("a toast stays while the server is away, tries again when asked, and goes when it is back", async () => {
  const onRetry = vi.fn();
  const at = (state: LinkState) => (
    <>
      <LinkToast state={state} onRetry={onRetry} />
      <Toaster />
    </>
  );
  const { rerender } = render(at("connecting"));
  expect(screen.queryByText("The server isn't answering")).toBeNull();
  rerender(at("offline"));
  expect(await screen.findByText("The server isn't answering")).toBeTruthy();
  expect(screen.getByText(/changes can't be saved/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledOnce();
  // still there: only the connection takes it away
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(screen.getByText("The server isn't answering")).toBeTruthy();
  // back, and lost again while the first toast is still leaving: said again
  rerender(at("connected"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  rerender(at("offline"));
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(screen.getByText("The server isn't answering")).toBeTruthy();
  rerender(at("connected"));
  await vi.waitFor(() => expect(screen.queryByText("The server isn't answering")).toBeNull());
});
