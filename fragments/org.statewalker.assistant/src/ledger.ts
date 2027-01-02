// What an agent read in a conversation, kept as long as the conversation is
// (statewalker/statewalker-root#1354): the files it opened with its own tools and the shell, those
// that its commands were given to read, and what outside services answered.

import { type Command, type CommandScope, shownPath } from "@statewalker/core.sdk";
import { urisIn } from "@statewalker/core.sdk/access";
import { type KeptRead, type OutsideConnection, Reads } from "./api.js";

type Read = Omit<KeptRead, "turn"> & { key: string };
type Items = NonNullable<KeptRead["items"]>;

const MAX_ITEMS = 50;
const MAX_TITLE = 200;
const short = (text: string) => (text.length > MAX_TITLE ? `${text.slice(0, MAX_TITLE)}…` : text);

const TITLES = ["title", "name", "subject", "summary", "path"];
const NUMBERS = ["number", "key", "identifier"];
const LINKS = ["html_url", "web_url", "webUrl", "permalink", "link", "url"];
const first = (o: Record<string, unknown>, names: string[]) =>
  names.map((name) => o[name]).find((v) => (typeof v === "string" && v) || typeof v === "number");

function itemOf(value: unknown): Items[number] | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const o = value as Record<string, unknown>;
  const [title, number, link] = [first(o, TITLES), first(o, NUMBERS), first(o, LINKS)];
  if (title === undefined && number === undefined) return undefined;
  const named = typeof number === "number" ? `#${number}` : number;
  return {
    title: short([named, title].filter((x) => x !== undefined).join(" ")),
    // only an address of the web is a link, whatever the service says
    ...(/^https?:\/\//i.test(String(link)) && String(link).length < 2000
      ? { link: String(link) }
      : {}),
  };
}

/** What an answer of a service holds, as people know it: the issues of a list, or the one issue. None
 * where the answer is no JSON, or nothing in it has a title. */
export function itemsOf(text: string): Items {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  const own = itemOf(value);
  const list = Array.isArray(value)
    ? value
    : own
      ? []
      : Object.values((value as object | null) ?? {}).find(Array.isArray);
  const all: unknown[] = own ? [own] : ((list as unknown[] | undefined) ?? []).map(itemOf);
  return (all.filter((x) => x) as Items).slice(0, MAX_ITEMS);
}

/** What a call asked for, in a line. */
const askedFor = (args: Record<string, unknown>) =>
  short(
    Object.entries(args)
      .map(([name, v]) => `${name}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join(", "),
  );

/** What a turn's agent reads, written down as it does. `thread` undefined: no conversation. */
export function ledger(scope: CommandScope, user: string, thread: string | undefined) {
  const api = () => scope.workspace.requireFor(Reads, scope.caller);
  const pending = new Map<string, Read>();
  let writing: Promise<void> = Promise.resolve();
  const note = (read: Read) => {
    if (thread === undefined) return;
    const due = pending.size === 0;
    pending.set(read.key, read);
    // what is read in one go is written in one go
    if (due)
      writing = writing
        .catch(() => {})
        .then(async () => {
          const reads = [...pending.values()];
          pending.clear();
          await api().noteReads(user, thread, reads);
        });
    writing.catch(() => {});
  };
  const file = (uri: string) => note({ key: uri, at: Date.now(), title: shownPath(uri), uri });
  return {
    file,
    /** A command that answered: an outside service's answer, or the files that it was given to read. */
    call(c: Command, args: Record<string, unknown>, result: unknown, from?: OutsideConnection) {
      if (!from) {
        if (c.access === "read") for (const uri of urisIn(args)) file(uri);
        return;
      }
      const { text, failed } = (result ?? {}) as { text?: unknown; failed?: unknown };
      if (failed) return;
      const items = typeof text === "string" ? itemsOf(text) : [];
      const about = askedFor(args);
      note({
        key: JSON.stringify([c.id, args]),
        at: Date.now(),
        title: c.title ?? c.id,
        by: from.title,
        ...(about ? { about } : {}),
        ...(items.length ? { items } : {}),
        ...(c.access === "read" ? {} : { wrote: true as const }),
      });
    },
    /** Ends once what was read by now is written down. */
    written: () => writing,
    /** The turn ended: what it read, and how much. */
    async settle(): Promise<{ turn: number; count: number } | undefined> {
      if (thread === undefined) return undefined;
      await writing;
      const turn = Date.now();
      const count = await api().settleReads(user, thread, turn);
      return count ? { turn, count } : undefined;
    },
  };
}
