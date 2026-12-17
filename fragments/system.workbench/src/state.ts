// The workbench's state in the app runtime, one per workspace (the `Workbench` adapter): the
// dialogs waiting for an answer (a queue per audience: one shows at a time), the last
// notifications, and the view last brought to the front. The workbench view object (views.ts),
// which every connection subscribes to, shows them, so a dialog a command asks shows in every tab
// and an agent may answer it; a dialog `answeredBy` one member shows instead in that member's own
// dialogs view, which the runtime serves to them alone (statewalker-platform#328). A command that asks waits
// for the answer: it should take its answers as arguments too, so that a caller with no page
// (the JSON API, an agent) does not have to answer.
//
// Source: statewalker-platform system.workbench's dialogs and notifications (`show-dialog`,
// `notify`, used by apps/files' commands). Simplified: no dialog types by id, no progress, no
// timeouts; pending dialogs live in memory (a runtime put to sleep forgets them).

import type { Workspace } from "@statewalker/core.kernel";
import { Views } from "@statewalker/core.kernel";
import {
  type DialogAnswer,
  type DialogSpec,
  dialogsView,
  ID,
  type Level,
  type NotificationAction,
  WORKBENCH_VIEW,
  type WorkbenchApi,
} from "./api.js";

export const WORKBENCH_TYPE = `${ID}/workbench`;
/** A member's dialogs view (`dialogsView`): the dialog on show for them. */
export const DIALOGS_TYPE = `${ID}/dialogs`;

/** Whom a dialog is for: its `answeredBy` member, or undefined (everyone connected). */
const audience = (spec: DialogSpec) => spec.answeredBy || undefined;
const KEEP = 20;

export interface Notification {
  id: string;
  level: Level;
  message: string;
  at: number;
  /** Its buttons, each running a command (absent when none). */
  actions?: NotificationAction[];
}

type Dialog = { id: string; spec: DialogSpec; resolve(a: DialogAnswer): void };

export class WorkbenchState implements WorkbenchApi {
  #workspace: Workspace;
  #dialogs: Dialog[] = [];
  #next = 0;
  notifications: Notification[] = [];
  /** The view last brought to the front, and a count the page tells one request from the next by. */
  focused: { id: string; n: number } | null = null;
  active: string | null = null;
  #onActive = new Set<(surfaceId: string) => void>();

  constructor(workspace: Workspace) {
    this.#workspace = workspace;
  }

  /** The workbench object reloads, so every connection sees the change; with `user`, that
   * member's dialogs view instead (opened for them). */
  #show(user?: string): void {
    const views = this.#workspace.require(Views);
    const ref = user
      ? { id: dialogsView(user), type: DIALOGS_TYPE, params: { user } }
      : { id: WORKBENCH_VIEW, type: WORKBENCH_TYPE };
    void views.open(ref).then(() => {
      void views.reload(ref.id);
    });
  }

  /** Shows the dialog on every connection, or on its `answeredBy` member's alone; the first
   * answer wins. With no connection that sees it, nobody can answer: it fails "unavailable" at
   * once (an agent passes the answer as an argument). */
  ask(spec: DialogSpec): Promise<DialogAnswer> {
    const user = audience(spec);
    if (!this.#workspace.require(Views).connections(user))
      return Promise.reject(new Error(`unavailable: no page to ask "${spec.title}"`));
    return new Promise((resolve) => {
      this.#dialogs.push({ id: `dialog-${++this.#next}`, spec, resolve });
      this.#show(user);
    });
  }

  notify(level: Level, message: string, options?: { actions?: NotificationAction[] }): void {
    const actions = options?.actions?.length ? { actions: options.actions } : {};
    this.notifications = [
      ...this.notifications,
      { id: `note-${++this.#next}`, level, message, at: Date.now(), ...actions },
    ].slice(-KEEP);
    this.#show();
  }

  focus(surfaceId: string): void {
    this.focused = { id: surfaceId, n: ++this.#next };
    this.#show();
  }

  onActive(listener: (surfaceId: string) => void): () => void {
    this.#onActive.add(listener);
    return () => this.#onActive.delete(listener);
  }

  /** A page shows `surfaceId` in front (a tab clicked, a view focused). */
  activate(surfaceId: string): void {
    if (surfaceId === this.active) return;
    this.active = surfaceId;
    for (const listener of this.#onActive) listener(surfaceId);
  }

  /** The dialog on show for `user`'s dialogs view, or (without `user`) on the workbench: the
   * oldest waiting for that audience. */
  current(user?: string) {
    const d = this.#dialogs.find((d) => audience(d.spec) === (user || undefined));
    return d ? { id: d.id, ...d.spec } : null;
  }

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

  dismiss(id: string): void {
    this.notifications = this.notifications.filter((n) => n.id !== id);
  }
}
