// What happened, kept after its toast is gone (sandclaw's Notifications prototype, its variant A):
// every notification this page was given, the runtime's to everyone and the member's own, in this
// browser only, for 30 days and at most 100. Its buttons are not kept: they are the runtime's, for
// as long as it holds the notification (an Undo of yesterday is not offered).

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
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Newest first. */
  getSnapshot = (): readonly Notice[] => {
    this.list ??= this.load();
    return this.list;
  };

  /** What `source` (a view object) holds now: new ones are kept, and the buttons are theirs. */
  update(
    source: string,
    notes: readonly Note[],
    act: (note: Note, action: { command: string; args: object }) => void,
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
    const known = new Set(this.getSnapshot().map((n) => n.key));
    const added = notes
      .filter((note) => !known.has(noticeKey(note)) && !(note.at && note.at <= this.clearedAt))
      .map((note) => ({
        key: noticeKey(note),
        level: String(note.level ?? "info"),
        message: String(note.message ?? ""),
        at: note.at ?? this.now(),
      }));
    // the buttons may have changed too: a new list, so that it is drawn again
    this.set([...added, ...this.getSnapshot()], added.length > 0);
  }

  actions(key: string): NoticeAction[] {
    return [...this.live.values()].flatMap((notes) => notes.get(key) ?? []);
  }

  markRead(): void {
    if (this.getSnapshot().some((n) => !n.read))
      this.set(this.getSnapshot().map((n) => ({ ...n, read: true })));
  }

  clear(): void {
    this.clearedAt = Math.max(this.clearedAt, ...this.getSnapshot().map((n) => n.at));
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

  private load(): readonly Notice[] {
    try {
      const { list, clearedAt } = JSON.parse(localStorage.getItem(this.storageKey()) ?? "{}");
      this.clearedAt = Number(clearedAt) || 0;
      return Array.isArray(list) ? this.kept(list.filter((n) => typeof n?.key === "string")) : [];
    } catch {
      return [];
    }
  }

  private kept(list: readonly Notice[]): readonly Notice[] {
    const since = this.now() - KEPT_MS;
    return list
      .filter((n) => n.at > since)
      .sort((a, b) => b.at - a.at)
      .slice(0, KEPT);
  }
}
