// The page's link to its app runtime: its connections (views, events, storages), each opened again
// until it answers when it closes (the runtime slept, the server restarted, the network left), and
// how they stand together, for the page to show.

/** `connecting`: a connection closed and is being opened again; `offline`: that did not work, and
 * the page keeps trying; `ended`: the server answers, and says this person has no access any more. */
export type LinkState = "connected" | "connecting" | "offline" | "ended";

const FIRST_RETRY_MS = 1_000;
const LAST_RETRY_MS = 10_000;

/** What a connection calls when it closed; `moved`: the page closed it to open it again under its
 * new session, so at once and without a word to the person. */
export type Closed = (moved?: boolean) => void;

interface Line {
  state: LinkState;
  attempt(): Promise<void>;
}

export class PageLink {
  private readonly lines = new Set<Line>();
  private readonly listeners = new Set<() => void>();
  private state: LinkState = "connected";

  getSnapshot = (): LinkState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Opens a connection and keeps it open. `open` is given what to call when it closes, and
   * whether it was open before. The first failure is the caller's: the page did not start. */
  async keep(open: (closed: Closed, again: boolean) => Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = FIRST_RETRY_MS;
    let trying = false;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void line.attempt(), delay);
      delay = Math.min(delay * 2, LAST_RETRY_MS);
    };
    const closed: Closed = (moved) => {
      if (moved) return void line.attempt();
      this.set(line, "connecting");
      delay = FIRST_RETRY_MS;
      later();
    };
    const line: Line = {
      state: "connected",
      attempt: async () => {
        if (trying) return;
        trying = true;
        clearTimeout(timer);
        try {
          await open(closed, true);
          this.set(line, "connected");
        } catch (e) {
          const ended = (e as { status?: number }).status === 403;
          this.set(line, ended ? "ended" : "offline");
          if (!ended) later();
        } finally {
          trying = false;
        }
      },
    };
    await open(closed, false);
    this.lines.add(line);
    this.update();
  }

  /** Tries every closed connection now, without waiting for its turn. */
  retry = (): void => {
    for (const line of this.lines) if (line.state !== "connected") void line.attempt();
  };

  private set(line: Line, state: LinkState): void {
    line.state = state;
    this.update();
  }

  private update(): void {
    const states = new Set([...this.lines].map((line) => line.state));
    const state =
      (["ended", "offline", "connecting"] as const).find((s) => states.has(s)) ?? "connected";
    if (state === this.state) return;
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}

/** This page's link to its runtime. */
export const pageLink = new PageLink();
