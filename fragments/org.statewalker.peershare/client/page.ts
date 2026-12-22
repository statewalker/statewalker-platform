// What the page holds for PeerShare's two views, one of each per member of the page's runtime
// (sandclaw's peershare.app sharer-app.tsx and guest-app.tsx): the Sharer's Services served and
// probed, its hub and its local proxy; the Guest's session and its open session origins. Each is
// an external store (React's `useSyncExternalStore`): the components read a snapshot and act
// through methods. Both live as long as the page: sharing stops with the tab, not with the view.

import { unreachable } from "@statewalker/httpeers-share";
import type { SharedService } from "../src/api.js";
import { GuestSession } from "./mesh/guest.js";
import { upstreamKinds } from "./mesh/kinds.js";
import { SharedServices } from "./mesh/services.js";
import { SharerHub } from "./mesh/sharing.js";
import type {
  GuestRecord,
  GuestState,
  MeshInit,
  ServiceHealth,
  SharerInvite,
  SharingState,
} from "./mesh/types.js";
import {
  checkProxy,
  type ProxyPage,
  type ProxySettings,
  type ProxyStatus,
  saveProxySettings,
} from "./proxy.js";
import { wantsHtml } from "./shell/errors.js";

/** What a view gives the page: the relay and the page Invites open (empty: this page). */
export interface MeshSettings {
  relayAddrs: string[];
  invitePage: string;
}

/** How a page builds its mesh state for a member (IndexedDB in a browser, memory in tests). */
export type MeshFactory = (user: string, settings: MeshSettings) => MeshInit;

class Store<S> {
  private readonly listeners = new Set<() => void>();
  protected state: S;
  constructor(initial: S) {
    this.state = initial;
  }
  getSnapshot = (): S => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  protected set(patch: Partial<S>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }
}

export interface SharerSnapshot {
  sharing: SharingState;
  /** Start is under way (reaching the relay). */
  starting: boolean;
  /** Why the last Start or Invite failed. */
  error: string;
  guests: GuestRecord[];
  /** The Invite its dialog shows: the last one made, until the dialog moves on. */
  invite?: SharerInvite;
  health: Record<string, ServiceHealth>;
  proxy: ProxySettings;
  proxyStatus: ProxyStatus;
  /** The browser will ask about local network access: nothing on this machine is reached until the
   * Sharer, told why, connects (`connectProxy`). */
  asksLocalNetwork: boolean;
}

const message = (e: unknown) => String((e as Error)?.message ?? e);

/** The Sharer in this page: the runtime's Services, served at `/s` on the hub this page is. */
export class SharerPage extends Store<SharerSnapshot> {
  private readonly table: SharedServices;
  private hub: SharerHub | undefined;
  private mesh: MeshInit | undefined;
  private settingsKey = "";
  private name = "";
  private checked = false;
  private latestCheck = 0;

  constructor(
    private readonly user: string,
    private readonly makeMesh: MeshFactory,
    private readonly win: ProxyPage,
    proxy: ProxySettings,
    private readonly fetcher: typeof fetch = (...a) => fetch(...a),
    asks: () => Promise<boolean> = async () => false,
  ) {
    super({
      sharing: { sharing: false },
      starting: false,
      error: "",
      guests: [],
      health: {},
      proxy,
      proxyStatus: "unchecked",
      asksLocalNetwork: false,
    });
    void asks()
      .catch(() => false)
      .then((asksLocalNetwork) => {
        // connected meanwhile: there is nothing left to ask
        if (this.reaching) return;
        if (asksLocalNetwork) this.set({ asksLocalNetwork });
        else this.reachProxy();
      });
    const kinds = upstreamKinds(() => {
      if (!this.reaching) return undefined;
      // The first request through the proxy checks it: opening the view never probes this machine.
      if (!this.checked) void this.checkProxy();
      const { url, key } = this.state.proxy;
      return { base: url, token: key };
    });
    this.table = new SharedServices(
      kinds,
      () => this.name,
      () => this.refresh(),
    );
  }

  /** The Services, the name and the mesh's settings, as the Sharer view has them now. */
  update(services: readonly SharedService[], name: string, settings: MeshSettings): void {
    this.name = name;
    const key = JSON.stringify(settings);
    if (key !== this.settingsKey) {
      this.settingsKey = key;
      this.mesh = settings.relayAddrs.length ? this.makeMesh(this.user, settings) : undefined;
    }
    this.table.set(services);
  }

  /** Whether a relay is set: without one, nothing can be shared. */
  get ready(): boolean {
    return this.mesh != null;
  }

  async start(): Promise<void> {
    if (this.hub || !this.mesh || this.state.starting) return;
    this.set({ starting: true, error: "" });
    const hub = new SharerHub(
      this.mesh,
      this.table.mount(),
      () => this.name || "PeerShare",
      () => this.refresh(),
    );
    try {
      await hub.start();
      this.hub = hub;
    } catch (e) {
      await hub.stop().catch(() => {});
      this.set({ error: message(e) });
    } finally {
      this.set({ starting: false });
      this.refresh();
    }
  }

  async stop(): Promise<void> {
    const hub = this.hub;
    this.hub = undefined;
    await hub?.stop();
    this.set({ invite: undefined });
    this.refresh();
  }

  /** An Invite for one person, `guestName` naming them in the Guests list. */
  async invite(guestName = ""): Promise<void> {
    if (!this.hub) return;
    try {
      this.set({ invite: await this.hub.invite(guestName), error: "" });
    } catch (e) {
      this.set({ error: message(e) });
    }
  }

  /** The dialog is done with this Invite; its link stays good. */
  dismissInvite(): void {
    this.set({ invite: undefined });
  }

  revoke(peerId: string): void {
    this.hub?.revoke(peerId);
  }

  probe(id: string): Promise<void> {
    return this.table.probe(id);
  }

  saveProxy(next: ProxySettings): void {
    saveProxySettings(this.win, next);
    this.set({ proxy: next });
    void this.checkProxy();
  }

  /** The Sharer read why the browser asks: go on, and let it ask. */
  connectProxy(): void {
    this.reachProxy();
    if (!this.checked) void this.checkProxy();
  }

  /** From here on the page may reach this machine; what waited for it is tested. */
  private reachProxy(): void {
    if (this.reaching) return;
    this.reaching = true;
    this.set({ asksLocalNetwork: false });
    for (const s of this.table.list()) if (s.kind === "bridged") void this.table.probe(s.id);
  }
  private reaching = false;

  async checkProxy(): Promise<void> {
    this.checked = true;
    this.reachProxy();
    // Only the latest check may report: an older one (a filtered port hangs) must not overwrite it.
    const run = ++this.latestCheck;
    this.set({ proxyStatus: "checking" });
    const status = await checkProxy(this.state.proxy, this.fetcher);
    if (run === this.latestCheck) this.set({ proxyStatus: status });
  }

  private refresh(): void {
    const health: Record<string, ServiceHealth> = {};
    for (const s of this.table.list()) {
      const h = this.table.healthOf(s.id);
      // not reached yet is not "can't be reached"
      if (h && (this.reaching || s.kind !== "bridged")) health[s.id] = h;
    }
    const { invite } = this.state;
    this.set({
      ...(invite && this.hub?.used(invite.id) ? { invite: { ...invite, used: true } } : {}),
      sharing: this.hub?.state() ?? { sharing: false },
      // Not sharing: the Guests are still members, and none of them is here.
      guests:
        this.hub?.guests() ??
        this.state.guests.map((g) => (g.status === "online" ? { ...g, status: "away" } : g)),
      health,
    });
  }
}

/** What the Guest is about to enter: an Invite it opened, or (`returning`) the session this browser
 * saved. Kept until it is in, or the Invite is answered or refused, so Try again has it. */
export interface GuestEntry {
  /** The Invite; none when a saved session resumes. */
  link?: string;
  sharerName: string;
  returning: boolean;
}

export interface GuestSnapshot {
  guest: GuestState;
  entry?: GuestEntry;
  /** Under way: a Join, a Resume or a Close. */
  busy: boolean;
  /** The Sharer's Services, as the Guest's last catalog read had them. */
  services: { id: string; name: string; isDefault: boolean; paused: boolean }[];
  /** Each opened Service's session URL. */
  sessions: Record<string, string>;
  /** The Services whose page did not come: the Sharer is there, the Service is not. */
  down: readonly string[];
  error: string;
}

/** The Guest in this page: its session on a Sharer's mesh, and the session origins it opened. */
export class GuestPage extends Store<GuestSnapshot> {
  private session: GuestSession | undefined;
  private settingsKey = "";
  private readonly opening = new Map<string, Promise<void>>();
  private readonly closers: Array<() => Promise<void>> = [];
  private catalogVersion = -1;

  constructor(
    private readonly user: string,
    private readonly makeMesh: MeshFactory,
    private readonly openSession: (
      serviceId: string,
      handler: (request: Request) => Promise<Response>,
    ) => Promise<{ url(path?: string): string; close(): Promise<void> }>,
  ) {
    super({
      guest: { stage: "no-link" },
      busy: false,
      services: [],
      sessions: {},
      down: [],
      error: "",
    });
  }

  /** The mesh's settings, as the Guest view has them. The relay a Guest joins through comes from
   * its Invite; the settings only name the page Invites open. */
  update(settings: MeshSettings): void {
    const key = JSON.stringify(settings);
    if (key === this.settingsKey && this.session) return;
    this.settingsKey = key;
    if (this.session) return;
    this.session = new GuestSession(this.makeMesh(this.user, settings), () => this.changed());
  }

  /** An Invite the page was opened on: shown, and joined only when the Guest says so. A Guest who
   * joined this Sharer before is let back in at once. */
  async offer(link: string): Promise<void> {
    try {
      const invited = await this.required().invited(link);
      if (invited.returning) return await this.join(link);
      const { sharerName } = invited;
      this.set({ entry: { link, ...invited }, guest: { stage: "invite", sharerName }, error: "" });
    } catch (e) {
      this.set({ error: message(e) });
    }
  }

  async join(link: string): Promise<void> {
    await this.run(async () => {
      const session = this.required();
      this.set({ entry: { link, ...(await session.invited(link)) } });
      return session.join(link);
    });
  }

  async resume(): Promise<void> {
    await this.run(async () => {
      const session = this.required();
      const saved = await session.saved();
      this.set({ entry: saved && { ...saved, returning: true } });
      return session.resume();
    });
  }

  /** Join, or Try again: the Invite on screen, or the saved session. */
  async enter(): Promise<void> {
    const link = this.state.entry?.link;
    await (link ? this.join(link) : this.resume());
  }

  /** Decline: the Invite is dropped. Nothing was stored, and the Sharer is not told. */
  decline(): void {
    const { entry } = this.state;
    if (!entry || this.state.busy) return;
    this.set({ entry: undefined, guest: { stage: "declined", sharerName: entry.sharerName } });
  }

  async close(): Promise<void> {
    await this.run(async () => {
      await this.closeSessions();
      return this.required().closeSession();
    });
  }

  /** The session URL of a Service, opening its origin the first time it is shown. */
  open(serviceId: string): void {
    if (this.state.sessions[serviceId] || this.opening.has(serviceId)) return;
    const session = this.required();
    const opened = this.openSession(serviceId, async (request) => {
      const response = await session.fetchService(serviceId, request);
      // only a page: an image or a call that fails is the Service's own affair
      if (wantsHtml(request) && unreachable(response) && !this.state.down.includes(serviceId))
        this.set({ down: [...this.state.down, serviceId] });
      return response;
    })
      .then((s) => {
        this.closers.push(() => s.close());
        this.set({ sessions: { ...this.state.sessions, [serviceId]: s.url("/") } });
      })
      .catch((e) => this.set({ error: message(e) }))
      .finally(() => this.opening.delete(serviceId));
    this.opening.set(serviceId, opened);
  }

  /** Try again: its frame is drawn anew, and asks for its page. */
  tryAgain(serviceId: string): void {
    this.set({ down: this.state.down.filter((id) => id !== serviceId) });
  }

  /** A socket a session frame asked for, over the mesh. */
  socket(serviceId: string, path: string, protocols: string[]) {
    return this.required().openSocket(serviceId, path, protocols);
  }

  private required(): GuestSession {
    if (!this.session) throw new Error("PeerShare's Guest view has not loaded yet.");
    return this.session;
  }

  private async run(fn: () => Promise<GuestState>): Promise<void> {
    this.set({ busy: true, error: "" });
    try {
      const guest = await fn();
      this.arrive(guest);
      this.set({ ...(guest.stage === "unreachable" ? {} : { entry: undefined }) });
      await this.readCatalog();
    } catch (e) {
      this.set({ error: message(e) });
    } finally {
      this.set({ busy: false });
    }
  }

  /** Where the Guest is now. In, or in again: a Service that was down is asked anew. */
  private arrive(guest: GuestState): void {
    const back = guest.stage === "joined" && this.state.guest.stage !== "joined";
    this.set({ guest, ...(back ? { down: [] } : {}) });
  }

  private changed(): void {
    const guest = this.session?.state() ?? { stage: "no-link" as const };
    this.arrive(guest);
    if ((guest.catalogVersion ?? 0) !== this.catalogVersion) void this.readCatalog();
  }

  private async readCatalog(): Promise<void> {
    const session = this.session;
    const guest = session?.state();
    if (!session || guest?.stage !== "joined") {
      if (this.state.services.length) this.set({ services: [] });
      return;
    }
    this.catalogVersion = guest.catalogVersion ?? 0;
    const services = await session.catalog().catch(() => this.state.services);
    // a Service paused or gone is not down: once it is back, it is asked anew
    const down = this.state.down.filter((id) => services.some((s) => s.id === id && !s.paused));
    this.set({ services, down });
  }

  private async closeSessions(): Promise<void> {
    const closers = this.closers.splice(0);
    await Promise.all(closers.map((c) => c().catch(() => {})));
    this.set({ sessions: {}, down: [] });
  }
}

/** An Invite the page was opened with (`#join=…`), taken from the address bar so it does not stay
 * on screen or in the history. It never reaches the runtime: the Guest view joins it. */
let pending: string | undefined;

export function takeInvite(win: Pick<ProxyPage, "location" | "history"> & { location: Location }) {
  const fragment = new URLSearchParams(win.location.hash.slice(1));
  if (!fragment.has("join")) return false;
  pending = win.location.href;
  win.history.replaceState(null, "", win.location.pathname + win.location.search);
  return true;
}

/** The pending Invite, once. */
export function pendingInvite(): string | undefined {
  const link = pending;
  pending = undefined;
  return link;
}
