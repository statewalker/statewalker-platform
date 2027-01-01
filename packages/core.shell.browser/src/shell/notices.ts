// What happened, kept after its toast is gone (sandclaw's Notifications prototype, its variant A):
// every notification this page was given, the runtime's to everyone and the member's own, in this
// browser only, for 30 days and at most 100. Its buttons are not kept: they are the runtime's, for
// as long as it holds the notification (an Undo of yesterday is not offered). Pages of the same
// runtime share the list: each takes in what the others stored before it stores its own.

export interface Notice {
  /** Its id and time: a runtime that started again counts its ids from one. */
  key: string;
  level: string;
  message: string;
  at: number;
  /** The list was opened since it came. */
  read?: boolean;
}

/** A notification as a view object's data has it. */
export interface Note {
  id: string;
  level?: string;
  message?: unknown;
  at?: number;
  actions?: { label: string; command: string; args?: object }[];
}

export interface NoticeAction {
  label: string;
  run(): void;
}

const KEPT = 100;
const KEPT_MS = 30 * 24 * 60 * 60_000;

/** One line of the list: a notice, and how many times it came. */
export interface NoticeLine extends Notice {
  times: number;
}

/** `list` (newest first) with what was said again in one line, where it was said last. */
export function linesOf(list: readonly Notice[]): NoticeLine[] {
  const lines = new Map<string, NoticeLine>();
  for (const notice of list) {
    const what = JSON.stringify([notice.level, notice.message]);
    const line = lines.get(what);
    if (line) line.times += 1;
    else lines.set(what, { ...notice, times: 1 });
  }
  return [...lines.values()];
}

export const noticeKey = (note: Note) => `${note.id}@${note.at ?? 0}`;

export class Notices {
  private readonly listeners = new Set<() => void>();
  private list: readonly Notice[] | undefined;
  /** The buttons of those the runtime still holds, by where they came from, then by key. */
  private readonly live = new Map<string, Map<string, NoticeAction[]>>();
  /** The time of the newest notice the person cleared: the runtime may still hold those. */
  private clearedAt = 0;

  constructor(
    private readonly storageKey: () => string,
    private readonly now: () => number = Date.now,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    if (this.listeners.size === 0) addEventListener("storage", this.stored);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) removeEventListener("storage", this.stored);
    };
  };

  /** Another page stored its list. */
  private readonly stored = (e: StorageEvent): void => {
    if (e.key === this.storageKey()) this.set(this.merged(), false);
  };

  /** Newest first. */
  getSnapshot = (): readonly Notice[] => {
    this.list ??= this.merged();
    return this.list;
  };

  /** What `source` (a view object) holds now: new ones are kept, and the buttons are theirs. Those
   * of `withdrawn` (their keys) are over, and go from the list. */
  update(
    source: string,
    notes: readonly Note[],
    act: (note: Note, action: { command: string; args: object }) => void,
    withdrawn: readonly string[] = [],
  ): void {
    this.live.set(
      source,
      new Map(
        notes.map((note) => [
          noticeKey(note),
          (note.actions ?? []).map(({ label, command, args }) => ({
            label: String(label),
            run: () => act(note, { command: String(command), args: args ?? {} }),
          })),
        ]),
      ),
    );
    const all = this.merged();
    const list = all.filter((n) => !withdrawn.includes(n.key));
    const known = new Set(list.map((n) => n.key));
    const added = notes
      .filter((note) => !known.has(noticeKey(note)) && !(note.at && note.at <= this.clearedAt))
      .map((note) => ({
        key: noticeKey(note),
        level: String(note.level ?? "info"),
        message: String(note.message ?? ""),
        at: note.at ?? this.now(),
      }));
    // the buttons may have changed too: a new list, so that it is drawn again
    this.set([...added, ...list], added.length > 0 || list.length < all.length);
  }

  actions(key: string): NoticeAction[] {
    return [...this.live.values()].flatMap((notes) => notes.get(key) ?? []);
  }

  markRead(): void {
    const list = this.merged();
    if (list.some((n) => !n.read)) this.set(list.map((n) => ({ ...n, read: true })));
  }

  clear(): void {
    this.clearedAt = Math.max(this.clearedAt, ...this.merged().map((n) => n.at));
    this.set([]);
  }

  private set(list: readonly Notice[], save = true): void {
    this.list = this.kept(list);
    if (save) {
      try {
        localStorage.setItem(
          this.storageKey(),
          JSON.stringify({ list: this.list, clearedAt: this.clearedAt }),
        );
      } catch {
        // storage refused or full: the list lasts as long as the page
      }
    }
    for (const listener of this.listeners) listener();
  }

  /** This page's list with what is stored, which another page may have changed: cleared for one is
   * cleared for all, and so is read. */
  private merged(): readonly Notice[] {
    const byKey = new Map((this.list ?? []).map((n) => [n.key, n]));
    try {
      const { list, clearedAt } = JSON.parse(localStorage.getItem(this.storageKey()) ?? "{}");
      this.clearedAt = Math.max(this.clearedAt, Number(clearedAt) || 0);
      for (const n of (Array.isArray(list) ? list : []) as Notice[]) {
        if (typeof n?.key !== "string") continue;
        byKey.set(n.key, n.read || !byKey.get(n.key)?.read ? n : { ...n, read: true });
      }
    } catch {
      // storage refused, or not ours: what this page has
    }
    return this.kept([...byKey.values()].filter((n) => n.at > this.clearedAt));
  }

  private kept(list: readonly Notice[]): readonly Notice[] {
    const since = this.now() - KEPT_MS;
    return list
      .filter((n) => n.at > since)
      .sort((a, b) => b.at - a.at)
      .slice(0, KEPT);
  }
}
