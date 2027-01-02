// @vitest-environment jsdom
// The client half in jsdom: the components the fragment declares, the Sharer drawing the runtime's
// Services and running its actions, the Guest's form, and a page opened on an Invite opening the
// Guest view without the Invite reaching the runtime.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { Toaster } from "@statewalker/core.ui.view-shadcn";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { memoryGuestStore, memoryKeyStore, nodeMeshPlatform } from "./support/mesh.js";

// Radix's Checkbox measures itself; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// this browser's IndexedDB, in memory: jsdom has none
vi.mock("../client/mesh/browser.js", async () => {
  const { memoryStorage } = await import("@statewalker/httpeers-hub");
  return {
    browserMesh: (init: { relayAddrs: string[]; invitePage: string }) => ({
      platform: nodeMeshPlatform,
      relayAddrs: init.relayAddrs,
      invitePage: init.invitePage,
      sharerKey: memoryKeyStore(),
      hubStorage: memoryStorage(),
      guestStore: memoryGuestStore(),
    }),
  };
});

// the page is on a public address, whose browser asks before it lets it reach this machine
const asks = vi.hoisted(() => ({ value: false }));
vi.mock("../client/proxy.js", async (original) => ({
  ...(await original<typeof import("../client/proxy.js")>()),
  asksLocalNetwork: async () => asks.value,
}));

const { activate, invitePageOf, PeerShareGuest, PeerShareSharer, start } = await import(
  "../client/client.js"
);
const { SharerHub } = await import("../client/mesh/sharing.js");
const { pendingInvite } = await import("../client/page.js");
const { PEERSHARE_GUEST, PEERSHARE_SHARER, ShowGuest, guestView, sharerView } = await import(
  "../src/api.js"
);
const { TEXTS } = await import("../src/texts.js");
const { GuestEnd, GuestInvite } = await import("../client/guest-screens.js");
const { GuestViewer } = await import("../client/guest-viewer.js");
const { checkDraft, ServiceForm } = await import("../client/service-form.js");
const { GuestList, InviteDialog } = await import("../client/sharer-guests.js");
const { encodeInvite } = await import("@statewalker/httpeers-share");
const fragment = (await import("../src/index.js")).default;

afterEach(() => {
  document.body.innerHTML = "";
});

/** A client whose surface `id` holds `model`; `run` records the actions. */
function clientWith(id: string, model: object) {
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === id ? model : undefined) as never);
  const run = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const props = { client, surfaceId: id, props: {}, node: {} } as unknown as ComponentProps;
  return { props, run };
}

const labels = { ...TEXTS } as Record<string, string>;
const service = {
  id: "app",
  name: "App",
  kind: "bridged",
  target: "http://localhost:3999",
  enabled: true,
  isDefault: true,
};

it("is the client half the fragment declares, with the shell as its assets", () => {
  const source = fragment.client?.source ?? "";
  expect(source).toBe("../client/client.tsx");
  expect(existsSync(join(import.meta.dirname, "../src", source))).toBe(true);
  expect(fragment.client?.components).toEqual([PEERSHARE_SHARER, PEERSHARE_GUEST]);
  expect(fragment.assets).toContain("shell/relay-sw.js");
});

it("registers its components, and leaves the tabs to its view types", () => {
  const component = vi.fn();
  const surface = vi.fn();
  activate({ define: vi.fn(), component, surface } as never);
  expect(component).toHaveBeenCalledWith(PEERSHARE_SHARER, PeerShareSharer);
  expect(component).toHaveBeenCalledWith(PEERSHARE_GUEST, PeerShareGuest);
  // it only says that its views show an embedded page
  expect(surface.mock.calls).toEqual([[{ match: expect.any(Function), embeds: true }]]);
  const types = (fragment.contributes ?? []).filter((c) => c.kind === "viewType");
  expect(
    types.map((t) => [(t as { title?: string }).title, (t as { icon?: string }).icon]),
  ).toEqual([
    ["PeerShare", "globe"],
    ["PeerShare Invite", "user-plus"],
  ]);
});

it("a relay that is none is said in words, with what one looks like and the way to the settings", () => {
  const id = sharerView("dora");
  const { props, run } = clientWith(id, {
    name: "Dora",
    services: [{ ...service, kind: "direct", target: "https://x.example" }],
    mesh: { relayAddrs: ["relay.cabin.example"], invitePage: "" },
    labels,
    status: "",
  });
  render(<PeerShareSharer {...props} />);
  const said = screen.getByText(/^The relay in the settings is not an address of one/);
  expect(said.textContent).toContain(
    "relay.cabin.example. One looks like /dns4/relay.example.com/",
  );
  // over the name's field, not under it
  const name = screen.getByLabelText(labels["sharer.name"] as string);
  expect(said.compareDocumentPosition(name)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  fireEvent.click(screen.getByText(labels["sharer.set-relay"] as string));
  expect(run).toHaveBeenLastCalledWith(id, { name: "settings", context: {} });
  // with a name and a service, what an invite still waits for
  expect(screen.getByText(labels["guests.invite.needs-relay"] as string)).toBeTruthy();
});

it("the Sharer draws the Services; without a relay it cannot start; its forms run the actions", async () => {
  const id = sharerView("alice");
  const { props, run } = clientWith(id, {
    title: "PeerShare",
    name: "Dirk",
    services: [service],
    mesh: { relayAddrs: [], invitePage: "" },
    labels,
    status: "A website must use https://",
  });
  render(<PeerShareSharer {...props} />);
  expect(screen.getByText("App")).toBeTruthy();
  expect(screen.getByText("http://localhost:3999")).toBeTruthy();
  expect(screen.getByText(labels["sharer.no-relay"] as string)).toBeTruthy();
  expect((screen.getByText(labels["sharer.start"] as string) as HTMLButtonElement).disabled).toBe(
    true,
  );
  expect(screen.getByTestId("sharing-state").textContent).toBe(labels["sharer.off"]);
  expect(screen.getByRole("alert").textContent).toBe("A website must use https://");

  // the name
  fireEvent.change(screen.getByLabelText(labels["sharer.name"] as string), {
    target: { value: "Dirk B." },
  });
  fireEvent.click(screen.getAllByText(labels["sharer.save"] as string)[0] as HTMLElement);
  expect(run).toHaveBeenLastCalledWith(id, { name: "set-name", context: { name: "Dirk B." } });

  // pause it
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  expect(run).toHaveBeenLastCalledWith(id, {
    name: "toggle",
    context: { id: "app", enabled: false },
  });

  // share another one
  fireEvent.click(screen.getByText(labels["services.add"] as string));
  fireEvent.change(await screen.findByLabelText(labels["services.name"] as string), {
    target: { value: "Docs" },
  });
  fireEvent.change(screen.getByLabelText(labels["services.address"] as string), {
    target: { value: "http://localhost:4000" },
  });
  fireEvent.click(within(screen.getByRole("dialog")).getByText(labels["services.save"] as string));
  expect(run).toHaveBeenLastCalledWith(id, {
    name: "add",
    context: { name: "Docs", kind: "bridged", target: "http://localhost:4000", isDefault: false },
  });

  // remove asks first
  fireEvent.click(screen.getByLabelText(`${labels["services.remove"]} App`));
  fireEvent.click(await screen.findByRole("button", { name: labels["services.remove"] as string }));
  expect(run).toHaveBeenLastCalledWith(id, { name: "remove", context: { id: "app" } });
});

it("the Sharer invites once its name is saved and a Service is shared, and is told which is missing", async () => {
  // sharing is on, without a mesh
  const spies = [
    vi.spyOn(SharerHub.prototype, "start").mockResolvedValue({ sharing: true }),
    vi.spyOn(SharerHub.prototype, "state").mockReturnValue({ sharing: true }),
    vi.spyOn(SharerHub.prototype, "guests").mockReturnValue([]),
  ];
  const drawn = async (member: string, model: object) => {
    const { props } = clientWith(sharerView(member), {
      mesh: { relayAddrs: ["/ip4/127.0.0.1/tcp/1/ws"], invitePage: "" },
      labels,
      ...model,
    });
    const view = render(<PeerShareSharer {...props} />);
    await waitFor(() =>
      expect(screen.getByTestId("sharing-state").textContent).toBe(labels["sharer.on"]),
    );
    const invite = screen.getByRole("button", { name: labels["guests.invite"] as string });
    const said = ["guests.invite.needs-name", "guests.invite.needs-service"].filter((k) =>
      screen.queryByText(labels[k] as string),
    );
    view.unmount();
    return { disabled: (invite as HTMLButtonElement).disabled, said };
  };
  try {
    expect(await drawn("unnamed", { name: " ", services: [service] })).toEqual({
      disabled: true,
      said: ["guests.invite.needs-name"],
    });
    const paused = { ...service, enabled: false };
    expect(await drawn("empty", { name: "Dirk", services: [paused] })).toEqual({
      disabled: true,
      said: ["guests.invite.needs-service"],
    });
    expect(await drawn("ready", { name: "Dirk", services: [service] })).toEqual({
      disabled: false,
      said: [],
    });
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

it("the Sharer reads why the browser asks before the page reaches this machine", async () => {
  asks.value = true;
  const fetched = vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("refused"));
  const mesh = { relayAddrs: [], invitePage: "" };
  // a website needs no local proxy: there is nothing to ask
  const site = { ...service, kind: "direct", target: "https://docs.example.com" };
  const web = clientWith(sharerView("web"), { name: "Dirk", services: [site], mesh, labels });
  const view = render(<PeerShareSharer {...web.props} />);
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByTestId("local-network")).toBeNull();
  view.unmount();
  fetched.mockClear();

  const { props } = clientWith(sharerView("asked"), {
    name: "Dirk",
    services: [service],
    mesh,
    labels,
  });
  render(<PeerShareSharer {...props} />);
  const notice = await screen.findByTestId("local-network");
  expect(notice.textContent).toContain(labels["proxy.asks.hint"]);
  expect(fetched).not.toHaveBeenCalled();
  fireEvent.click(within(notice).getByRole("button", { name: labels["proxy.connect"] as string }));
  expect(screen.queryByTestId("local-network")).toBeNull();
  await waitFor(() => expect(fetched).toHaveBeenCalled());
  asks.value = false;
  fetched.mockRestore();
});

it("the Guest asks for a link, and says when it is not an Invite", async () => {
  const id = guestView("claudia");
  const { props } = clientWith(id, {
    title: "PeerShare Invite",
    mesh: { relayAddrs: [], invitePage: "" },
    labels,
  });
  render(<PeerShareGuest {...props} />);
  // the view resumes a saved session first: none here
  const join = await screen.findByText(labels["guest.join"] as string);
  await waitFor(() => expect((join as HTMLButtonElement).disabled).toBe(false));
  fireEvent.change(screen.getByLabelText(labels["guest.link"] as string), {
    target: { value: "http://localhost:8795/#nothing" },
  });
  fireEvent.click(join);
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toMatch(/not a PeerShare invite/),
  );
});

it("a page opened on an Invite opens the Guest view, and keeps the Invite from the runtime", async () => {
  history.replaceState(null, "", "/?app=peershare#join=abc&from=Dirk");
  const run = vi.fn().mockResolvedValue({ surfaceId: guestView("claudia") });
  await start({ run } as never);
  expect(run).toHaveBeenCalledWith(ShowGuest.id, {});
  expect(JSON.stringify(run.mock.calls)).not.toContain("join=");
  expect(location.hash).toBe("");
  expect(location.search).toBe("?app=peershare");
  expect(pendingInvite()).toBe("http://localhost:3000/?app=peershare#join=abc&from=Dirk");
  expect(pendingInvite()).toBeUndefined();
  // a page without one opens nothing
  run.mockClear();
  await start({ run } as never);
  expect(run).not.toHaveBeenCalled();
});

it("Invites open this page as anyone opens it: without the Sharer's runtime", () => {
  expect(
    invitePageOf(
      new URL("http://127.0.0.1:8794/?host=server&runtime=alice/peershare&app=x#join=old"),
    ),
  ).toBe("http://127.0.0.1:8794/?host=server&app=x");
});

it("the Guest view shows a pending Invite before joining it, and Decline drops it", async () => {
  const link = encodeInvite("http://localhost:3000/", {
    relayAddrs: ["/ip4/127.0.0.1/tcp/1/ws"],
    sharerPeerId: "12D3KooWDirk",
    invitationId: "one",
    sharerName: "Dirk",
  });
  history.replaceState(null, "", new URL(link).pathname + new URL(link).hash);
  await start({ run: vi.fn().mockResolvedValue(undefined) } as never);
  const id = guestView("declining");
  const { props } = clientWith(id, { mesh: { relayAddrs: [], invitePage: "" }, labels });
  render(<PeerShareGuest {...props} />);
  await screen.findByText("Dirk invited you to see their services");
  expect(screen.getByRole("button", { name: "Join Dirk" })).toBeTruthy();
  expect(screen.queryByLabelText(labels["guest.link"] as string)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: labels["guest.decline"] as string }));
  expect(screen.getByTestId("guest-stage").textContent).toBe("You declined Dirk's invite");
  expect(screen.getByText(labels["guest.declined.hint"] as string)).toBeTruthy();
  // another link can still be joined
  expect(screen.getByLabelText(labels["guest.link"] as string)).toBeTruthy();
});

it("the Invite says what it is doing, and offers Try again when the Sharer does not answer", () => {
  const on = { onJoin: vi.fn(), onDecline: vi.fn(), onClose: vi.fn() };
  const base = { labels, sharerName: "Dirk", returning: false, joining: false, ...on };
  const view = render(<GuestInvite {...base} joining connecting="relay" unreachable={false} />);
  expect((screen.getByText("Joining…") as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("status").textContent).toBe(labels["guest.connecting.relay"]);

  view.rerender(<GuestInvite {...base} unreachable />);
  expect(screen.getByTestId("guest-unreachable").textContent).toContain(
    "Dirk's computer isn't answering",
  );
  fireEvent.click(screen.getByText("Try again"));
  expect(on.onJoin).toHaveBeenCalledOnce();

  // who joined before has a session to close, not an Invite to decline
  view.rerender(<GuestInvite {...base} returning unreachable />);
  expect(screen.queryByText("Decline")).toBeNull();
  fireEvent.click(screen.getByText("Close session"));
  expect(on.onClose).toHaveBeenCalledOnce();
});

it.each(["invite-used", "invite-expired", "declined", "revoked"] as const)(
  "the end page %s names the Sharer and says what to do",
  (stage) => {
    render(<GuestEnd labels={labels} sharerName="Dirk" stage={stage} />);
    const text = screen.getByRole("status").textContent ?? "";
    expect(text).toContain((labels[`guest.${stage}`] as string).replace("{name}", "Dirk"));
    expect(text).toContain((labels[`guest.${stage}.hint`] as string).replace("{name}", "Dirk"));
  },
);

it("the Invite dialog asks whom it is for, then shows the link, and says when it is spent", () => {
  const on = { onMake: vi.fn(), onAnother: vi.fn(), onClose: vi.fn() };
  const view = render(<InviteDialog labels={labels} {...on} />);
  fireEvent.change(screen.getByLabelText(labels["guests.name"] as string), {
    target: { value: " Claudia " },
  });
  fireEvent.click(screen.getByText(labels["guests.invite.make"] as string));
  expect(on.onMake).toHaveBeenCalledExactlyOnceWith("Claudia");

  const invite = {
    id: "one",
    url: "http://localhost:3000/#join=abc",
    expiresAt: Date.now() + 3 * 3_600_000,
    guestName: "Claudia",
    used: false,
  };
  view.rerender(<InviteDialog labels={labels} {...on} invite={invite} />);
  expect(screen.getByRole("heading").textContent).toBe("Invite Claudia");
  // the page's own part draws the link and its Copy button, in the interface language
  expect(screen.getByText(invite.url).closest("[data-slot=copy-text]")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Copy Invite link" })).toBeTruthy();
  const qr = screen.getByRole("img", { name: labels["guests.invite.qr"] as string });
  expect(qr.querySelector("svg")).toBeTruthy();
  expect(screen.getByText("The link works once. It expires in 3 h.")).toBeTruthy();

  // spent or expired: nothing left to send, and a new link to make
  view.rerender(<InviteDialog labels={labels} {...on} invite={{ ...invite, used: true }} />);
  expect(screen.getByTestId("invite-ended").textContent).toContain("Claudia joined with this link");
  expect(screen.queryByText(invite.url)).toBeNull();
  view.rerender(<InviteDialog labels={labels} {...on} invite={{ ...invite, expiresAt: 1 }} />);
  expect(screen.getByTestId("invite-ended").textContent).toBe(labels["guests.invite.expired"]);
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent.click(screen.getByText(labels["guests.invite.another"] as string));
  expect(on.onAnother).toHaveBeenCalledOnce();
});

it("the Guests list names each Guest, and Revoke asks first", async () => {
  const onRevoke = vi.fn();
  const joinedAt = Date.now();
  render(
    <GuestList
      labels={labels}
      onRevoke={onRevoke}
      canRevoke
      guests={[
        { peerId: "12D3KooWClaudia", name: "Claudia", joinedAt, status: "online" },
        { peerId: "12D3KooWabcdef", joinedAt, status: "left" },
      ]}
    />,
  );
  expect(screen.getByText("Guest abcdef")).toBeTruthy();
  expect(screen.getAllByText(/^joined /)).toHaveLength(2);
  // only who is still in can be revoked
  fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
  expect(await screen.findByText("Revoke Claudia?")).toBeTruthy();
  expect(onRevoke).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Revoke" }));
  expect(onRevoke).toHaveBeenCalledExactlyOnceWith("12D3KooWClaudia");
});

it("the viewer keeps a paused Service's tab and says why, and says when the Sharer is away", async () => {
  const on = { onSelect: vi.fn(), onClose: vi.fn() };
  const app = { id: "app", name: "App", paused: false };
  const docs = { id: "docs", name: "Docs", paused: false };
  const base = {
    labels,
    sharerName: "Dirk",
    offline: false,
    down: [] as string[],
    onTryAgain: vi.fn(),
    shown: "app",
    frame: (s: { name: string }) => <p>frame of {s.name}</p>,
    ...on,
  };
  render(<Toaster />);
  const view = render(<GuestViewer {...base} services={[app, docs]} />);
  expect(screen.getByTestId("guest-link").textContent).toBe("Connected");
  expect(screen.getByText("frame of App")).toBeTruthy();
  expect(screen.queryByText(/reconnects by itself/)).toBeNull();

  view.rerender(<GuestViewer {...base} services={[{ ...app, paused: true }, docs]} />);
  expect(screen.getByRole("tab", { name: "App" })).toBeTruthy();
  expect(screen.getByText("Dirk paused App")).toBeTruthy();
  expect(screen.queryByText("frame of App")).toBeNull();

  // away: what was on screen stays, dimmed, and a toast says why until the Sharer is back
  view.rerender(<GuestViewer {...base} offline services={[app, docs]} />);
  expect(screen.getByTestId("guest-link").textContent).toBe("Offline");
  expect(await screen.findByText(/reconnects by itself/)).toBeTruthy();
  expect(screen.getByText("frame of App")).toBeTruthy();

  // back, and away again while the first toast is still leaving: said again
  view.rerender(<GuestViewer {...base} services={[app, docs]} />);
  await new Promise((resolve) => setTimeout(resolve, 100));
  view.rerender(<GuestViewer {...base} offline services={[app, docs]} />);
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(screen.getByText(/reconnects by itself/)).toBeTruthy();

  // the Sharer is there, the Service is not: said in its place, with a way to try again
  view.rerender(<GuestViewer {...base} services={[app, docs]} down={["app"]} />);
  await waitFor(() => expect(screen.queryByText(/reconnects by itself/)).toBeNull());
  expect(screen.getByText("App isn't answering")).toBeTruthy();
  expect(screen.queryByText("frame of App")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(base.onTryAgain).toHaveBeenCalledExactlyOnceWith("app");

  view.rerender(<GuestViewer {...base} services={[]} />);
  expect(screen.getByText("Dirk isn't sharing anything right now")).toBeTruthy();
});

it("where a Service is follows from its address, and what is wrong is a text by its field", () => {
  const check = (target: string, name = "Docs", id?: string) =>
    checkDraft({ id, name, target, isDefault: false }, [service] as never);
  for (const local of ["http://localhost:5173", "http://192.168.1.4", "http://nas.local:5000"])
    expect(check(local)).toEqual({ kind: "bridged" });
  expect(check("https://docs.example.org/a")).toEqual({ kind: "direct" });
  expect(check("http://docs.example.org")).toEqual({ target: "form.needs-https" });
  expect(check("https://93.184.216.34")).toEqual({ target: "form.needs-domain-name" });
  expect(check("localhost:5173")).toEqual({ target: "form.not-a-url" });
  expect(check("", "")).toEqual({ name: "form.needs-name", target: "form.not-a-url" });
  // a name is used once, except by the Service that has it
  expect(check("http://localhost:1", " app ")).toEqual({ name: "form.name-taken" });
  expect(check("http://localhost:1", "App", "app")).toEqual({ kind: "bridged" });
});

it("the Service form stays open on a mistake, with what was typed", () => {
  const onSave = vi.fn();
  render(
    <ServiceForm
      draft={{ name: "", target: "", isDefault: false }}
      services={[]}
      labels={labels}
      onSave={onSave}
      onCancel={vi.fn()}
    />,
  );
  const address = screen.getByLabelText(labels["services.address"] as string) as HTMLInputElement;
  fireEvent.change(address, { target: { value: "http://example.org" } });
  expect(screen.queryByRole("alert")).toBeNull(); // not before the Sharer tries
  fireEvent.click(screen.getByText(labels["services.save"] as string));
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getAllByRole("alert").map((e) => e.textContent)).toEqual([
    labels["form.needs-name"],
    labels["form.needs-https"],
  ]);
  expect(address.value).toBe("http://example.org");
  fireEvent.change(screen.getByLabelText(labels["services.name"] as string), {
    target: { value: "Site " },
  });
  fireEvent.change(address, { target: { value: "https://example.org" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByTestId("service-kind").textContent).toBe(labels["services.kind.direct"]);
  fireEvent.click(screen.getByText(labels["services.save"] as string));
  expect(onSave).toHaveBeenCalledExactlyOnceWith({
    name: "Site",
    target: "https://example.org",
    kind: "direct",
    isDefault: false,
  });
});
