// The workbench's state in the app runtime, one per workspace (the `Workbench` adapter): the
// dialogs waiting for an answer (a queue: one shows at a time), the last notifications, and the
// view last brought to the front. All are shown by the workbench view object (views.ts), which every connection subscribes to, so a
// dialog a command asks shows in every tab and an agent may answer it. A command that asks waits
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
  ID,
  type Level,
  type NotificationAction,
  WORKBENCH_VIEW,
  type WorkbenchApi,
} from "./api.js";

export const WORKBENCH_TYPE = `${ID}/workbench`;
const KEEP = 20;

export interface Notification {
  id: string;
  level: Level;
  message: string;
  at: number;
  /** Its buttons, each running a command (absent when none). */
  actions?: NotificationAction[];
}

export class WorkbenchState implements WorkbenchApi {
  #workspace: Workspace;
  #dialogs: { id: string; spec: DialogSpec; resolve(a: DialogAnswer): void }[] = [];
  #next = 0;
  notifications: Notification[] = [];
  /** The view last brought to the front, and a count the page tells one request from the next by. */
  focused: { id: string; n: number } | null = null;
  active: string | null = null;
  #onActive = new Set<(surfaceId: string) => void>();

  constructor(workspace: Workspace) {
    this.#workspace = workspace;
  }

  /** The workbench object reloads, so every connection sees the change. */
  #show(): void {
    const views = this.#workspace.require(Views);
    void views.open({ id: WORKBENCH_VIEW, type: WORKBENCH_TYPE }).then(() => {
      void views.reload(WORKBENCH_VIEW);
    });
  }

  /** Shows the dialog on every connection; the first answer wins. With no connection, nobody
   * can answer: it fails "unavailable" at once (an agent passes the answer as an argument). */
  ask(spec: DialogSpec): Promise<DialogAnswer> {
    if (!this.#workspace.require(Views).connections())
      return Promise.reject(new Error(`unavailable: no page to ask "${spec.title}"`));
    return new Promise((resolve) => {
      this.#dialogs.push({ id: `dialog-${++this.#next}`, spec, resolve });
      this.#show();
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

  /** The dialog on show: the oldest waiting. */
  current() {
    const d = this.#dialogs[0];
    return d ? { id: d.id, ...d.spec } : null;
  }

  /** `by`: the answering connection's user. A dialog for another user takes from anyone else only
   * its dismissal (`cancel`), which never does more than refuse, so it never blocks the queue. */
  answer(id: string, answer: DialogAnswer, by?: string): void {
    const i = this.#dialogs.findIndex((d) => d.id === id);
    if (i < 0) throw new Error(`No dialog ${id} (answered already?)`);
    const only = this.#dialogs[i]?.spec.answeredBy;
    if (only && by !== only && answer.choice !== "cancel")
      throw new Error(`Only ${only} answers this dialog`);
    const [dialog] = this.#dialogs.splice(i, 1);
    dialog?.resolve(answer);
  }

  dismiss(id: string): void {
    this.notifications = this.notifications.filter((n) => n.id !== id);
  }
}
