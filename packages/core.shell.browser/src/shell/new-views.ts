// The views that came while the application was in use (an installed fragment's): new until they are
// opened. Kept in this browser, per runtime, as the fragments known here and the commands of the views
// not opened yet; what is there when a browser comes first is not new, nor is a view of a fragment that
// was there and that an installed application only names.

interface Kept {
  /** The fragments that ran when this browser looked last. */
  known: string[];
  fresh: string[];
}

const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

export class NewViews {
  #key = "";
  #kept: Kept = { known: [], fresh: [] };
  #arrived: readonly string[] = [];
  #version = 0;
  readonly #listeners = new Set<() => void>();

  /** `commands`: what opens the views that the places name now; `fragments`: those that run. */
  start(commands: readonly string[], fragments: readonly string[], runtime = ""): void {
    this.#key = `statewalker.views:${runtime}`;
    this.#arrived = [];
    let kept: Partial<Kept> | null = null;
    try {
      kept = JSON.parse(localStorage.getItem(this.#key) ?? "null");
    } catch {
      // storage refused, or not what was kept: nothing is new
    }
    const known = texts(kept?.known);
    this.#kept = { known: known.length ? known : [...fragments], fresh: texts(kept?.fresh) };
    this.#take(commands, fragments);
  }

  /** What opens the views there are after an install or a removal: those that came are told. */
  update(commands: readonly string[], fragments: readonly string[]): void {
    this.#arrived = [...this.#arrived, ...this.#take(commands, fragments)];
    this.#changed();
  }

  #take(commands: readonly string[], fragments: readonly string[]): string[] {
    const { known, fresh } = this.#kept;
    const came = commands.filter((c) => !known.includes(c.slice(0, c.indexOf("/"))));
    // one that went may come again
    this.#kept = {
      known: [...fragments],
      fresh: [...fresh.filter((c) => commands.includes(c)), ...came],
    };
    this.#save();
    return came;
  }

  has = (command: string): boolean => this.#kept.fresh.includes(command);

  /** They were opened: not new any more. */
  seen(commands: readonly (string | undefined)[]): void {
    const fresh = this.#kept.fresh.filter((c) => !commands.includes(c));
    if (fresh.length === this.#kept.fresh.length) return;
    this.#kept = { ...this.#kept, fresh };
    this.#save();
    this.#changed();
  }

  /** Those that came while this page was open and that nobody was told of. */
  arrived = (): readonly string[] => this.#arrived;
  told(commands: readonly string[]): void {
    this.#arrived = this.#arrived.filter((c) => !commands.includes(c));
  }

  #save(): void {
    try {
      localStorage.setItem(this.#key, JSON.stringify(this.#kept));
    } catch {
      // storage refused or full: known while the page is open
    }
  }

  #changed(): void {
    this.#version++;
    for (const l of this.#listeners) l();
  }
  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  readonly version = (): number => this.#version;
}

export const newViews = new NewViews();
