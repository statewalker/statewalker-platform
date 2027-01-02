// The workbench's state in the app runtime, one per workspace (the `Workbench` adapter): the
// dialogs waiting for an answer (a queue per audience: one shows at a time), the last
// notifications (the runtime's, to everyone, and each member's own, #415), and the view last
// brought to the front. The workbench view object (views.ts),
// which every connection subscribes to, shows them, so a dialog a command asks shows in every tab
// and an agent may answer it; a dialog `answeredBy` one member shows instead in that member's own
// dialogs view, which the runtime serves to them alone (statewalker-platform#328). A command that asks waits
// for the answer: it should take its answers as arguments too, so that a caller with no page
// (the JSON API, an agent) does not have to answer.
//
// Source: statewalker-platform system.workbench's dialogs and notifications (`show-dialog`,
// `notify`, used by apps/files' commands). Simplified: no dialog types by id, no progress, no
// timeouts; pending dialogs live in memory (a runtime put to sleep forgets them).

import type { CommandAccess, RuntimeApi, Workspace } from "@statewalker/core.sdk";
import { declare, Jobs, Members, ON_PAGE, Settings, Views } from "@statewalker/core.sdk";
import {
  type DialogAnswer,
  type DialogSpec,
  DialogsChanged,
  dialogsView,
  type FileMoved,
  type FocusedPage,
  ID,
  type Level,
  type Member,
  type MemberText,
  type NotificationAction,
  type NotifyOptions,
  ProjectChosen,
  SETTINGS_VIEW,
  WORKBENCH_VIEW,
  type WorkbenchApi,
  WorkbenchChanged,
} from "./api.js";
import { OpenTabs } from "./tabs.js";

const { key } = declare(ID);

export const WORKBENCH_TYPE = key("workbench");
/** A member's dialogs view (`dialogsView`): the dialog on show for them. */
export const DIALOGS_TYPE = key("dialogs");

/** What a member may do on the runtime now; undefined for one who is no member. */
export function levelOf(runtime: RuntimeApi, user: string): CommandAccess | undefined {
  try {
    return runtime.member(user).level;
  } catch {
    return undefined;
  }
}

/** Whom a dialog is for: its `answeredBy` member, or undefined (everyone connected). */
/** A dialog as the page draws it. */
const shown = (d: Dialog) => ({ id: d.id, ...d.spec });
const audience = (spec: DialogSpec) => spec.answeredBy || undefined;
const KEEP = 20;
/** How many of a member's taken back are told to their pages. */
const WITHDRAWN = 50;

export interface Notification {
  id: string;
  level: Level;
  message: string;
  at: number;
  /** Its buttons, each running a command (absent when none). */
  actions?: NotificationAction[];
  /** Listed by the page's bell, with no toast. */
  quiet?: true;
  /** What it is about (`NotifyOptions.key`). */
  key?: string;
}

type Focused = { id: string; n: number };
type Dialog = {
  id: string;
  spec: DialogSpec;
  /** The page the asking call came from. */
  page?: string;
  resolve(a: DialogAnswer): void;
};

export class WorkbenchState implements WorkbenchApi {
  #workspace: Workspace;
  #dialogs: Dialog[] = [];
  #next = 0;
  /** Counts the requests to bring a view to the front. From the clock: a page that stayed open
   * while the runtime restarted knows the next ones for new. */
  #focuses = Date.now();
  notifications: Notification[] = [];
  /** Each member's own notifications (`notify` to them), shown in their dialogs view alone. */
  #mine = new Map<string, Notification[]>();
  /** The last taken back, as the page's own list names them (`<id>@<at>`): it still holds them. */
  #withdrawn = new Map<string, string[]>();
  /** The view last brought to the front, and a count the page tells one request from the next by. */
  focused: Focused | null = null;
  /** The same per member, for the page that asked (`focus` on it), in their dialogs view alone. */
  #focused = new Map<string, Focused & { page?: string }>();
  /** Which editors each page shows. */
  readonly #tabs: OpenTabs;
  active: string | null = null;
  #onActive = new Set<(surfaceId: string, user?: string) => void>();

  constructor(workspace: Workspace) {
    this.#workspace = workspace;
    this.#tabs = new OpenTabs((page, user) => !!workspace.require(Views).serves?.(page, user));
  }

  /** The level each member of a page here had last: their own view says it (`level`), and says it
   * again once it changes. */
  readonly #levels = new Map<string, CommandAccess | undefined>();
  #followLevel(user: string, runtime: RuntimeApi): void {
    if (!this.#workspace.registry.has(Members.id)) return;
    if (!this.#levels.size)
      this.#workspace.require(Members).onChange(() => {
        for (const [who, before] of this.#levels) {
          const now = levelOf(runtime, who);
          if (now === before) continue;
          this.#levels.set(who, now);
          if (now) this.#show(who);
        }
      });
    this.#levels.set(user, levelOf(runtime, user));
  }

  /** While a page is asked something: a connection that ends says nothing, so what it was asked is
   * shown again to its member, whose other pages take it over (`currentOn`). */
  #followPages(): void {
    const users = () => new Set(this.#dialogs.flatMap((d) => (d.page ? [audience(d.spec)] : [])));
    if (this.#unfollow || !this.#workspace.registry.has(Members.id)) return;
    this.#unfollow = this.#workspace.require(Members).onChange(() => {
      const asked = users();
      for (const user of asked) if (user) this.#show(user);
      if (asked.size) return;
      this.#unfollow?.();
      this.#unfollow = undefined;
    });
  }
  #unfollow: (() => void) | undefined;

  /** The workbench object reloads, so every connection sees the change; with `user`, that
   * member's dialogs view instead (opened for them). Announced as a typed change: the hub
   * reloads the open views whose type declares it, once per turn. */
  #show(user?: string): void {
    const views = this.#workspace.require(Views);
    const ref = user
      ? { id: dialogsView(user), type: DIALOGS_TYPE, params: { user } }
      : { id: WORKBENCH_VIEW, type: WORKBENCH_TYPE };
    void views.open(ref).then(() => {
      if (user) this.#workspace.publish(DialogsChanged, { user });
      else this.#workspace.publish(WorkbenchChanged, {});
    });
  }

  /** Shows the dialog on every connection, or on its `answeredBy` member's alone; the first
   * answer wins. With no connection that sees it, nobody can answer: it fails "unavailable" at
   * once (an agent passes the answer as an argument). */
  ask(spec: DialogSpec): Promise<DialogAnswer> {
    return this.#ask(spec);
  }

  /** The workbench for a call that came from a page of `user`: it asks them there. */
  [ON_PAGE]({ page, user }: { page: string; user: string }): WorkbenchApi {
    const all = this;
    return {
      ask: (spec) => all.#ask({ ...spec, answeredBy: audience(spec) ?? user }, page),
      notify: (...given) => all.notify(...given),
      withdraw: (...given) => all.withdraw(...given),
      // what a page's own call brings to that page may be what its dialog was answered for: the page
      // gives it the keys then
      focus: (id, on) =>
        on?.user === user && on.page === page
          ? all.#focus({ id, own: true }, on)
          : all.focus(id, on),
      moved: (...given) => all.moved(...given),
      focusOutput: (...given) => all.focusOutput(...given),
      onActive: (listener) => all.onActive(listener),
      projectOf: (user) => all.projectOf(user),
      workOn: (...given) => all.workOn(...given),
      get active() {
        return all.active;
      },
    };
  }

  #ask(spec: DialogSpec, page?: string): Promise<DialogAnswer> {
    const user = audience(spec);
    if (!this.#workspace.require(Views).connections(user))
      return Promise.reject(new Error(`unavailable: no page to ask "${spec.title}"`));
    return new Promise((resolve) => {
      this.#dialogs.push({
        id: `dialog-${++this.#next}`,
        spec,
        resolve,
        ...(page ? { page } : {}),
      });
      if (page) this.#followPages();
      this.#show(user);
    });
  }

  notify(level: Level, message: string | MemberText, options?: NotifyOptions): void {
    const { job } = options ?? {};
    const its = options?.key ?? (job ? `${ID}/job/${job}` : undefined);
    const more = {
      ...(options?.actions?.length ? { actions: options.actions } : {}),
      ...(its ? { key: its } : {}),
    };
    const user = options?.user || undefined;
    // the texts are worked out now, whatever the setting says: a sender may count on its
    // function having been called
    const notes: { member?: string; note: Notification }[] = [];
    const to = (member: string | undefined, text: string) =>
      notes.push({
        member,
        note: { id: `note-${++this.#next}`, level, message: text, at: Date.now(), ...more },
      });
    if (typeof message === "string") to(user, message);
    else this.#each(message, user, to);
    if (!notes.length) return;
    const add = (quiet: boolean) => {
      for (const { member, note } of notes) this.#add(quiet ? { ...note, quiet } : note, member);
    };
    const over = () => {
      if (!job || !its) return;
      for (const { member } of notes) this.#untilEnded(job, its, member);
    };
    if (!options?.setting) {
      add(false);
      over();
      return;
    }
    this.#workspace
      .require(Settings)
      .get(options.setting)
      .catch((e) => console.error(`${ID}: ${options.setting} was not read:`, e))
      .then((shown) => {
        if (shown === "off") return;
        add(shown === "bell");
        over();
      });
  }

  #add(note: Notification, member?: string): void {
    const others = (notes: Notification[]) => notes.filter((n) => !note.key || n.key !== note.key);
    if (member === undefined)
      this.notifications = [...others(this.notifications), note].slice(-KEEP);
    else this.#mine.set(member, [...others(this.#mine.get(member) ?? []), note].slice(-KEEP));
    this.#show(member);
  }

  /** Takes the notification `key` back when `job` ends, or now if it has. */
  #untilEnded(job: string, key: string, user?: string): void {
    const { registry } = this.#workspace;
    if (!registry.has(Jobs.id)) return;
    const jobs = this.#workspace.require(Jobs);
    const off = jobs.onChange(({ job: { id }, ended }) => {
      if (ended && id === job) over();
    });
    const over = () => {
      off();
      this.withdraw(key, user);
    };
    jobs.get(job).then(
      ({ ended }) => ended !== undefined && over(),
      () => over(), // gone already
    );
  }

  withdraw(key: string, user?: string): void {
    const notes = user ? this.notificationsOf(user) : this.notifications;
    const kept = notes.filter((n) => n.key !== key);
    if (kept.length === notes.length) return;
    if (user) {
      this.#mine.set(user, kept);
      const gone = notes.filter((n) => n.key === key).map((n) => `${n.id}@${n.at}`);
      this.#withdrawn.set(user, [...this.withdrawnOf(user), ...gone].slice(-WITHDRAWN));
    } else this.notifications = kept;
    this.#show(user || undefined);
  }

  /** The text `message` gives each member served now (or `user` alone). */
  #each(message: MemberText, user: string | undefined, to: (member: string, text: string) => void) {
    for (const member of this.#members(user)) {
      let text: string | undefined;
      try {
        text = message(member);
      } catch (e) {
        console.error(`${ID}: a notification's text failed for ${member.user}:`, e);
      }
      if (typeof text === "string" && text) to(member.user, text);
    }
  }

  /** The members served now (or `only`), each seeing what every token of theirs sees (the
   * runtime's view hub decides; their tokens stay there). */
  #members(only?: string): Member[] {
    const served = this.#workspace.require(Views).members?.() ?? [];
    return served.filter((m) => only === undefined || m.user === only);
  }

  /** Those of a member's own that were taken back. */
  withdrawnOf(user: string): string[] {
    return this.#withdrawn.get(user) ?? [];
  }

  /** A member's own notifications (their dialogs view shows them). */
  notificationsOf(user: string): Notification[] {
    return this.#mine.get(user) ?? [];
  }

  /** The view last brought to the front on one of a member's pages. */
  focusedOf(user: string): (Focused & { page?: string }) | null {
    return this.#focused.get(user) ?? null;
  }

  focus(surfaceId: string, on?: FocusedPage): void {
    this.#focus({ id: surfaceId }, on);
  }

  #focus(view: { id: string; ran?: true; own?: true }, on?: FocusedPage): void {
    const focused = { ...view, n: ++this.#focuses };
    if (on) this.#focused.set(on.user, { ...focused, ...(on.page ? { page: on.page } : {}) });
    else this.focused = focused;
    this.#show(on?.user);
  }

  /** The page's tabs show `open`: what no page shows any more, and what none shows. */
  async pageTabs(
    page: string,
    open: readonly string[],
    runtime: RuntimeApi,
    user?: string,
    leaving?: boolean,
  ) {
    const hub = this.#workspace.require(Views);
    // the member's own view: what a page tells that a reader may tell too goes there
    if (user && !leaving) {
      this.#followLevel(user, runtime);
      const own = await hub.open({ id: dialogsView(user), type: DIALOGS_TYPE, params: { user } });
      // it may be older than their level: they connect again when that changes
      if (((await hub.get(own))?.data.level ?? undefined) !== this.#levels.get(user))
        await hub.reload(own);
    }
    const views = await hub.list();
    // a page came or goes: what the one gone was asked is asked on the others
    const asked = this.#dialogs.filter((d) => d.page && user && audience(d.spec) === user);
    if (leaving) for (const d of asked) if (d.page === page) delete d.page;
    if (asked.length) this.#show(user);
    // the settings it showed close with it
    if (leaving && this.#settings.pages.has(page) && !this.#settings.everywhere) {
      if (this.closeSettings(page)) this.endSettings();
    }
    return { ...this.#tabs.show(user, page, open, views, leaving), asked: this.#focuses };
  }

  /** The moves the pages of a member follow (without `user`: of the pages of no one). */
  movesOf(user?: string): readonly FileMoved[] {
    return this.#tabs.movesOf(user);
  }

  async moved(from: string, to: string): Promise<void> {
    const views = this.#workspace.require(Views);
    await views.moveStates?.(from, to);
    // shown before `from` closes: a page is told of the move first
    for (const user of this.#tabs.moved(from, to)) {
      const id = await views.open(
        user
          ? { id: dialogsView(user), type: DIALOGS_TYPE, params: { user } }
          : { id: WORKBENCH_VIEW, type: WORKBENCH_TYPE },
      );
      await views.reload(id);
    }
  }

  focusOutput(output: unknown, { user, page }: { user: string | undefined; page: unknown }): void {
    const surfaceId = (output as { surfaceId?: unknown } | null | undefined)?.surfaceId;
    if (typeof surfaceId === "string" && user && typeof page === "string" && page)
      this.#focus({ id: surfaceId, ran: true }, { user, page });
  }

  onActive(listener: (surfaceId: string, user?: string) => void): () => void {
    this.#onActive.add(listener);
    return () => this.#onActive.delete(listener);
  }

  /** What each member's pages last brought to the front. */
  #fronts = new Map<string, string>();

  /** A page of `user`'s shows `surfaceId` in front (a tab clicked, a view focused). It tells so by
   * the workbench object and by the member's own view: it is one time. */
  activate(surfaceId: string, user?: string): void {
    if (surfaceId === this.#fronts.get(user ?? "")) return;
    this.#fronts.set(user ?? "", surfaceId);
    this.active = surfaceId;
    for (const listener of this.#onActive) listener(surfaceId, user);
  }

  #projects = new Map<string, string>();

  projectOf(user: string): string | undefined {
    return this.#projects.get(user);
  }

  workOn(uri: string, user: string): void {
    if (this.#projects.get(user) === uri) return;
    this.#projects.set(user, uri);
    this.#workspace.publish(ProjectChosen, { user });
  }

  /** The dialog waiting longest for `user` (their dialogs view), or (without `user`) for anyone
   * (the workbench), whichever page it was asked on: what a reader with no page answers. */
  current(user?: string) {
    const d = this.#dialogs.find((d) => audience(d.spec) === (user || undefined));
    return d ? shown(d) : null;
  }

  /** What each of `user`'s pages shows: the oldest dialog asked on it, by page; under "" the oldest
   * asked on none, or on a page that is gone, which the others show. */
  currentOn(user: string): Record<string, ReturnType<typeof shown>> {
    const pages: Record<string, ReturnType<typeof shown>> = {};
    for (const d of this.#dialogs)
      if (audience(d.spec) === user)
        pages[d.page && this.#isServed(d.page, user) ? d.page : ""] ??= shown(d);
    return pages;
  }

  #isServed = (page: string | undefined, user: string | undefined) =>
    !!page && !!this.#workspace.require(Views).serves?.(page, user);

  /** The settings dialog opens on `page` (of `user`), or on every page when the call came from
   * none. */
  openSettings(page: string | undefined, user: string | undefined, group?: string): void {
    if (group) this.#settings.at = { group, n: ++this.#next, ...(page ? { page } : {}) };
    if (page && this.#isServed(page, user)) this.#settings.pages.set(page, user);
    else this.#settings.everywhere = true;
  }

  /** It closes on `page`, or everywhere. Whether no page shows it any more: one that is gone,
   * closed or not, shows nothing. */
  closeSettings(page: string | undefined): boolean {
    const { everywhere, pages, at } = this.#settings;
    if (everywhere || !page) pages.clear();
    else pages.delete(page);
    for (const [other, user] of pages) if (!this.#isServed(other, user)) pages.delete(other);
    // the group asked for is that opening's alone
    const kept = pages.size && at?.page !== page ? { at } : {};
    this.#settings = { everywhere: false, pages, ...kept };
    return pages.size === 0;
  }

  /** Closes the settings' view and those its groups show, which are drawn in the dialog alone. */
  endSettings(): void {
    const views = this.#workspace.require(Views);
    views.close(SETTINGS_VIEW);
    for (const { view } of this.#workspace.registry.settings().groups)
      if (view) views.close(view.id);
  }

  /** The group the settings were last asked to open at, and by which page. */
  settingsAt(): { group: string; n: number; page?: string } | null {
    return this.#settings.at ?? null;
  }

  /** The pages that show the settings; null: every page does (also when the view is open and no
   * page is known to have asked for it: the runtime restarted). */
  settingsOn(): string[] | null {
    const { everywhere, pages } = this.#settings;
    return everywhere || !pages.size ? null : [...pages.keys()];
  }
  #settings: {
    everywhere: boolean;
    /** By page, whose it is. */
    pages: Map<string, string | undefined>;
    at?: { group: string; n: number; page?: string };
  } = { everywhere: false, pages: new Map() };

  /** `by`: the answering connection's user (none: the runtime's own). A member's dialog is
   * answered by that member alone: anyone else is told it does not exist, as it is not shown
   * to them. */
  answer(id: string, answer: DialogAnswer, by?: string): void {
    const i = this.#dialogs.findIndex((d) => d.id === id);
    const only = i < 0 ? undefined : audience((this.#dialogs[i] as Dialog).spec);
    if (i < 0 || (only && by !== undefined && by !== only))
      throw new Error(`No dialog ${id} (answered already?)`);
    const [dialog] = this.#dialogs.splice(i, 1);
    dialog?.resolve(answer);
    // the other view showing this audience's queue (the one that answered reloads by itself)
    this.#show(only);
  }

  /** Closes a notification: with `user`, one of that member's own (no one else's). */
  dismiss(id: string, user?: string): void {
    if (user === undefined) {
      this.notifications = this.notifications.filter((n) => n.id !== id);
      return;
    }
    const mine = this.#mine.get(user);
    if (mine)
      this.#mine.set(
        user,
        mine.filter((n) => n.id !== id),
      );
  }
}
