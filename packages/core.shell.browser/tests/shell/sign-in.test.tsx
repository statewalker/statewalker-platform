import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PasskeyError } from "../../src/connection/passkey.js";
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

const invitation = {
  name: "bob",
  runtime: "alice/notes",
  by: "alice",
  level: "write",
  state: "waiting",
} as const;

it("says who invites to which workspace, and joins it", async () => {
  const enroll = vi.fn(async () => signed);
  render(
    <SignIn
      invited={{ name: "bob", invite: "i1" }}
      invitation={invitation}
      enroll={enroll}
      decline={async () => {}}
      onSignedIn={() => {}}
    />,
  );
  expect(screen.getByText(/alice invites you to the workspace “alice\/notes”/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Join" }));
  await waitFor(() => expect(enroll).toHaveBeenCalled());
});

it("declines, and still takes another link after", async () => {
  const decline = vi.fn(async () => {});
  const enroll = vi.fn(async () => signed);
  render(
    <SignIn
      invited={{ name: "bob", invite: "i1" }}
      invitation={invitation}
      enroll={enroll}
      decline={decline}
      onSignedIn={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  await screen.findByText("You declined the invite");
  expect(decline).toHaveBeenCalledWith("i1");
  fireEvent.change(screen.getByLabelText("Invite link"), {
    target: { value: "https://app.example/?runtime=alice%2Fnotes#invite=bob.i2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(enroll).toHaveBeenCalledWith({ name: "bob", invite: "i2" }));
});

it("a link that ended says so at once", () => {
  render(
    <SignIn
      ended="This invite no longer works."
      enroll={async () => signed}
      onSignedIn={() => {}}
    />,
  );
  expect(screen.getByText("This invite no longer works.")).toBeTruthy();
  expect(screen.getByLabelText("Invite link")).toBeTruthy();
});

it.each([
  ["accepted", "has been used"],
  ["declined", "was declined"],
  ["cancelled", "was cancelled"],
] as const)("a link already %s offers nothing to join", (state, says) => {
  render(
    <SignIn
      invited={{ name: "bob", invite: "i1" }}
      invitation={{ ...invitation, state }}
      enroll={async () => signed}
      decline={async () => {}}
      onSignedIn={() => {}}
    />,
  );
  expect(screen.getByText(new RegExp(says))).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
});

it("signs in with a passkey, and says why when it did not", async () => {
  const passkey = vi.fn(async () => signed);
  passkey.mockRejectedValueOnce(new PasskeyError("other"));
  const onSignedIn = vi.fn();
  render(<SignIn enroll={async () => signed} passkey={passkey} onSignedIn={onSignedIn} />);
  const button = screen.getByRole("button", { name: "Sign In with a Passkey" });
  fireEvent.click(button);
  await screen.findByText(/does not sign anybody in/);
  fireEvent.click(button);
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(signed));
});

it("offers no passkey to who opens an invite, nor where the browser has none", () => {
  const { rerender } = render(<SignIn enroll={async () => signed} onSignedIn={() => {}} />);
  expect(screen.queryByRole("button", { name: /Passkey/ })).toBeNull();
  rerender(
    <SignIn
      key="invited"
      invited={{ name: "alice", invite: "i1" }}
      enroll={async () => signed}
      passkey={async () => signed}
      onSignedIn={() => {}}
    />,
  );
  expect(screen.queryByRole("button", { name: /Passkey/ })).toBeNull();
});

const invited = { name: "alice", invite: "i1" };

it("makes a passkey as an invite is taken, the name first", async () => {
  const done: string[] = [];
  render(
    <SignIn
      invited={invited}
      enroll={async () => {
        done.push("name");
        return signed;
      }}
      addPasskey={async () => done.push("passkey")}
      onSignedIn={() => done.push("in")}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Create a Passkey" }));
  await waitFor(() => expect(done).toEqual(["name", "passkey", "in"]));
});

it("keeps who cancelled the passkey in, to try again or go on without", async () => {
  const enroll = vi.fn(async () => signed);
  const addPasskey = vi.fn(async () => {});
  addPasskey.mockRejectedValueOnce(new PasskeyError("cancelled"));
  addPasskey.mockRejectedValueOnce(new PasskeyError("cancelled"));
  const onSignedIn = vi.fn();
  render(
    <SignIn invited={invited} enroll={enroll} addPasskey={addPasskey} onSignedIn={onSignedIn} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Create a Passkey" }));
  await screen.findByText("You are in, alice");
  expect(onSignedIn).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Create a Passkey" }));
  await waitFor(() => expect(addPasskey).toHaveBeenCalledTimes(2));
  const without = screen.getByRole("button", { name: "Continue without a Passkey" });
  await waitFor(() => expect((without as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(without);
  expect(onSignedIn).toHaveBeenCalledWith(signed);
  expect(enroll).toHaveBeenCalledTimes(1); // an invite works once
});

it("goes in when the device has a passkey for the name already", async () => {
  const onSignedIn = vi.fn();
  render(
    <SignIn
      invited={invited}
      enroll={async () => signed}
      addPasskey={async () => {
        throw new PasskeyError("known");
      }}
      onSignedIn={onSignedIn}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Create a Passkey" }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(signed));
});

it("asks for no passkey when the invite did not work, or the person wants none", async () => {
  const addPasskey = vi.fn(async () => {});
  const enroll = vi.fn(async () => signed);
  enroll.mockRejectedValueOnce(new Error("This invite has been used"));
  const onSignedIn = vi.fn();
  render(
    <SignIn invited={invited} enroll={enroll} addPasskey={addPasskey} onSignedIn={onSignedIn} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Create a Passkey" }));
  await screen.findByText("This invite has been used");
  // another link, pasted, offers the same choice
  fireEvent.change(screen.getByLabelText("Invite link"), {
    target: { value: "https://app.example/#invite=alice.i2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.click(await screen.findByRole("button", { name: "Continue without a Passkey" }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(signed));
  expect(enroll).toHaveBeenLastCalledWith({ name: "alice", invite: "i2" });
  expect(addPasskey).not.toHaveBeenCalled();
});

it("tells each person who comes without an invite what to do", () => {
  const { rerender } = render(
    <SignIn enroll={async () => signed} passkey={async () => signed} onSignedIn={() => {}} />,
  );
  expect(screen.getByText(/been here before, use your passkey/)).toBeTruthy();
  expect(screen.getByText(/New here\? Open the invite link/)).toBeTruthy();
  expect(screen.getByText(/run this application yourself/)).toBeTruthy();
  rerender(
    <SignIn
      refused="alice"
      enroll={async () => signed}
      passkey={async () => signed}
      onSignedIn={() => {}}
    />,
  );
  expect(screen.getByText(/no longer opens “alice”. Sign in with your passkey/)).toBeTruthy();
});

it("sets a new server up: a name, its passkey, and in", async () => {
  const setUp = vi.fn(async () => signed);
  const addPasskey = vi.fn(async () => {});
  const onSignedIn = vi.fn();
  render(
    <SignIn
      setUp={setUp}
      enroll={async () => signed}
      addPasskey={addPasskey}
      onSignedIn={onSignedIn}
    />,
  );
  expect(screen.getByRole("heading").textContent).toBe("Set up this server");
  const name = screen.getByLabelText("Your name");
  fireEvent.change(name, { target: { value: "Al ice" } });
  fireEvent.click(screen.getByRole("button", { name: "Create a Passkey" }));
  await screen.findByText(/A name has 1 to 64/);
  expect(setUp).not.toHaveBeenCalled();
  fireEvent.change(name, { target: { value: "Alice " } });
  fireEvent.click(screen.getByRole("button", { name: "Create a Passkey" }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(signed));
  expect(setUp).toHaveBeenCalledWith("alice");
  expect(addPasskey).toHaveBeenCalledOnce();
});

it("lets the first person in when their passkey is not made, under the name they took", async () => {
  const setUp = vi.fn(async () => signed);
  const addPasskey = vi.fn(async () => {
    throw new PasskeyError("cancelled");
  });
  const onSignedIn = vi.fn();
  render(
    <SignIn
      setUp={setUp}
      enroll={async () => signed}
      addPasskey={addPasskey}
      onSignedIn={onSignedIn}
    />,
  );
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "alice" } });
  fireEvent.click(screen.getByRole("button", { name: "Create a Passkey" }));
  await screen.findByText(/You are in/);
  expect(screen.queryByLabelText("Your name")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Continue without a Passkey" }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(signed));
  expect(setUp).toHaveBeenCalledOnce();
});

it("asks for an invite once somebody else set the server up first", async () => {
  const setUp = async () => {
    throw Object.assign(new Error("This server has its keeper already"), { status: 409 });
  };
  render(<SignIn setUp={setUp} enroll={async () => signed} onSignedIn={() => {}} />);
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "alice" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByText("This server has its keeper already");
  expect(screen.getByLabelText("Invite link")).toBeTruthy();
});

it("starts at once where nobody needs an invite, and still takes one", async () => {
  const start = vi.fn(async () => signed);
  const onSignedIn = vi.fn();
  render(
    <SignIn
      start={start}
      passkey={async () => signed}
      enroll={async () => signed}
      onSignedIn={onSignedIn}
    />,
  );
  expect(screen.getByRole("button", { name: "Sign In with a Passkey" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "I Have an Invite Link" }));
  expect(screen.getByLabelText("Invite link")).toBeTruthy();
  cleanup();
  render(<SignIn start={start} enroll={async () => signed} onSignedIn={onSignedIn} />);
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(signed));
  expect(start).toHaveBeenCalledOnce();
});

it("shows an invite first where anybody may start", () => {
  render(
    <SignIn
      start={async () => signed}
      invited={{ name: "alice", invite: "i1" }}
      enroll={async () => signed}
      onSignedIn={() => {}}
    />,
  );
  expect(screen.getByRole("heading").textContent).toBe("Welcome, alice");
  expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
});

it("starts in this browser first, where that can be, and on the server next", async () => {
  const startHere = vi.fn();
  const start = vi.fn(async () => signed);
  const onSignedIn = vi.fn();
  const open = { start, startHere, enroll: async () => signed, onSignedIn };
  render(<SignIn {...open} />);
  const names = screen.getAllByRole("button").map((b) => b.textContent);
  expect(names).toEqual(["Start in This Browser", "Start on This Server", "I Have an Invite Link"]);
  fireEvent.click(screen.getByRole("button", { name: "Start in This Browser" }));
  expect(startHere).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Start on This Server" }));
  await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(signed));
  cleanup();
  // a server that lets nobody in by themselves
  render(<SignIn {...open} start={undefined} />);
  expect(screen.queryByRole("button", { name: "Start on This Server" })).toBeNull();
  expect(screen.getByRole("button", { name: "Start in This Browser" })).toBeTruthy();
  cleanup();
  // and a new one, which waits for its keeper
  render(<SignIn {...open} setUp={async () => signed} />);
  expect(screen.getByRole("heading").textContent).toBe("Set up this server");
  expect(screen.getByRole("button", { name: "Start in This Browser" })).toBeTruthy();
});
