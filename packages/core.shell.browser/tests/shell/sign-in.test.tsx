import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SignIn } from "../../src/shell/sign-in.js";

afterEach(cleanup);
const signed = { name: "alice", token: "t" };

it("greets who was invited, and takes the invite", async () => {
  const enroll = vi.fn(async () => signed);
  const onSignedIn = vi.fn();
  render(
    <SignIn invited={{ name: "alice", invite: "i1" }} enroll={enroll} onSignedIn={onSignedIn} />,
  );
  expect(screen.getByRole("heading").textContent).toBe("Welcome, alice");
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(signed));
  expect(enroll).toHaveBeenCalledWith({ name: "alice", invite: "i1" });
});

it("asks anybody else for an invite link, and refuses another text", async () => {
  const enroll = vi.fn(async () => signed);
  render(<SignIn enroll={enroll} onSignedIn={() => {}} />);
  const button = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  const link = screen.getByLabelText("Invite link");
  fireEvent.change(link, { target: { value: "hello" } });
  fireEvent.click(button);
  await screen.findByText("That is not an invite link. Copy the whole link.");
  fireEvent.change(link, { target: { value: "https://app.example/#invite=alice.i1" } });
  fireEvent.click(button);
  await waitFor(() => expect(enroll).toHaveBeenCalledWith({ name: "alice", invite: "i1" }));
});

it("says why an invite did not work, and lets another be pasted", async () => {
  render(
    <SignIn
      invited={{ name: "alice", invite: "i1" }}
      enroll={async () => {
        throw new Error("This invite has been used");
      }}
      onSignedIn={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByText("This invite has been used");
  expect(screen.getByLabelText("Invite link")).toBeTruthy();
});

it("asks who is signed in already before another name takes their place", () => {
  const enroll = vi.fn(async () => signed);
  const onSignedIn = vi.fn();
  render(
    <SignIn
      invited={{ name: "bob", invite: "i1" }}
      current={signed}
      enroll={enroll}
      onSignedIn={onSignedIn}
    />,
  );
  expect(screen.getByText(/signed in as alice here/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Stay signed in as alice" }));
  expect(onSignedIn).toHaveBeenCalledWith(signed);
  expect(enroll).not.toHaveBeenCalled();
});

it("tells a person whose key the host no longer accepts what to ask for", () => {
  render(<SignIn refused="alice" enroll={async () => signed} onSignedIn={() => {}} />);
  expect(screen.getByText(/no longer opens “alice”/)).toBeTruthy();
});
