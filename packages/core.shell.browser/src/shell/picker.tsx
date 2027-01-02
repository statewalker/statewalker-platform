// The page's dialog to find one thing by typing (the kit's Command dialog): the commands the page
// offers, or what a client half lists (`openPicker`: the explorer's files). One at a time; the
// arrow keys and Enter choose, Escape closes. The workbench draws it (`PickerDialog`), as it runs
// what is chosen.

import {
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

type Label = readonly [key: string, english: string];

export interface PickerItem {
  /** Its name in the list (a command's, a file's URI): unique. */
  id: string;
  label: string;
  /** What tells it from another of the same label, after it in a quiet colour (a file's folder). */
  detail?: string;
  /** Other words it is found by, not shown. */
  words?: readonly string[] | undefined;
  /** It makes or changes something: what is found by name comes before it when only a word of `words`
   * names it. */
  acts?: boolean;
  icon?: string;
  /** The keys that do the same. */
  hint?: string;
  /** What choosing it does: a command of the runtime, or the page's own act. */
  choose: { command: string; args?: Record<string, unknown> } | (() => void);
}

export interface Picker {
  /** What it is, for a screen reader. */
  title: Label;
  placeholder: Label;
  /** In their order while nothing is typed; with a `note` for the foot of the list (what it leaves
   * out). */
  items(): PickerList | Promise<PickerList>;
  /** What else is found by the text typed, after the items that hold it: asked once the typing
   * rests. */
  more?(query: string): Promise<readonly PickerItem[]>;
}

export type PickerList =
  | readonly PickerItem[]
  | { items: readonly PickerItem[]; note?: Label | undefined };

const open = {
  picker: undefined as Picker | undefined,
  listeners: new Set<() => void>(),
  set(picker: Picker | undefined) {
    open.picker = picker;
    for (const l of open.listeners) l();
  },
  subscribe(l: () => void) {
    open.listeners.add(l);
    return () => void open.listeners.delete(l);
  },
};

/** Shows `picker`, in place of the one shown. */
export const openPicker = (picker: Picker): void => open.set(picker);

/** Whether one is shown. */
export const picking = (): boolean => !!open.picker;

/** The rest in the typing after which more is asked for (ms), and the shortest text it is for. */
const REST = 200;
const SHORTEST = 2;

/** How many are drawn: typing finds the others. */
const DRAWN = 100;

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** How well `item` is found by `query`, the best first; undefined when it lacks a word of it. Letter
 * case and accents aside: its name is the query (a file's, without its extension), its name starts
 * with it or one of its other `words` is it, a word of its name starts with it, its name holds it,
 * only a word names a command that `acts`, the rest. */
function rankOf(item: PickerItem, wanted: string, words: string[]): number | undefined {
  const label = plain(item.label);
  const others = (item.words ?? []).map(plain);
  const whole = [item.detail ? plain(item.detail) : "", label, ...others].join("/");
  if (!words.every((w) => whole.includes(w))) return undefined;
  if (label === wanted || label.replace(/(?<=.)\.[^.\s]+$/, "") === wanted) return 0;
  const at = label.indexOf(wanted);
  const named = others.includes(wanted);
  if (at === 0 || (named && !item.acts)) return 1;
  if (at > 0) return /[\p{L}\p{N}]/u.test(label[at - 1] ?? "") ? 3 : 2;
  return named ? NAMED : words.every((w) => label.includes(w)) ? NAMED + 1 : NAMED + 2;
}
/** From here on, the query is not in the name as it is typed. */
const NAMED = 4;

/** The items holding every word of `query`, the best first (`rankOf`) and in their own order among
 * equals, at most `most`; `more` is what was found by other means: what it names comes before those
 * that the query is not in the name of, the rest of it last. */
export function found(
  items: readonly PickerItem[],
  query: string,
  more: readonly PickerItem[] = [],
  most = Number.POSITIVE_INFINITY,
): readonly PickerItem[] {
  const wanted = plain(query).trim();
  if (!wanted) return [...items.slice(0, most), ...more];
  const words = wanted.split(/\s+/);
  const last = NAMED + 3;
  const ranked = items
    .flatMap((item) => {
      const rank = rankOf(item, wanted, words);
      return rank === undefined ? [] : [{ item, rank }];
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, most);
  const others = more.map((item) => {
    const rank = rankOf(item, wanted, words) ?? last;
    return { item, rank: rank === 0 ? 0 : rank < NAMED ? NAMED - 1 : last };
  });
  return [...ranked, ...others].sort((a, b) => a.rank - b.rank).map(({ item }) => item);
}

type Translate = (key: string, english: string) => string;

/** The picker on show, if any; `run` runs a command chosen in it. */
export function PickerDialog({
  t,
  run,
}: {
  t: Translate;
  run(command: string, args: Record<string, unknown>): void;
}) {
  const picker = useSyncExternalStore(open.subscribe, () => open.picker);
  return picker ? <Shown key={picker.title[0]} picker={picker} t={t} run={run} /> : null;
}

function Shown({
  picker,
  t,
  run,
}: {
  picker: Picker;
  t: Translate;
  run(command: string, args: Record<string, unknown>): void;
}) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<readonly PickerItem[]>();
  const [note, setNote] = useState<Label>();
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => picker.items())
      .then(
        (list) => {
          if (!live) return;
          const { items, note = undefined } = "items" in list ? list : { items: list };
          setItems(items);
          setNote(note);
        },
        (e) => live && setFailed(String((e as Error)?.message ?? e)),
      );
    return () => {
      live = false;
    };
  }, [picker]);
  const [more, setMore] = useState<{ of: string; items: readonly PickerItem[] }>();
  const wanted = query.trim();
  const asks = !!picker.more && wanted.length >= SHORTEST;
  useEffect(() => {
    if (!asks) return;
    let live = true;
    const timer = setTimeout(() => {
      picker.more?.(wanted).then(
        (items) => live && setMore({ of: wanted, items }),
        // what it lists by itself stays found
        () => live && setMore({ of: wanted, items: [] }),
      );
    }, REST);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [picker, asks, wanted]);
  const searching = asks && more?.of !== wanted;
  const shown = useMemo(
    // until the answer for this text comes, what was found for the one before stays in place
    () => found(items ?? [], query, asks ? more?.items : undefined, DRAWN),
    [items, query, asks, more],
  );
  // the first is the one that Enter takes, also when a better one comes later, until the person goes
  // to another
  const [at, setAt] = useState("");
  const moved = useRef(false);
  const first = shown[0]?.id ?? "";
  useEffect(() => {
    if (!moved.current) setAt(first);
  }, [first]);
  const icons = shown.some((i) => i.icon) || items?.some((i) => i.icon);
  const choose = ({ choose }: PickerItem) => {
    open.set(undefined);
    if (typeof choose === "function") choose();
    else run(choose.command, choose.args ?? {});
  };
  const none =
    failed ??
    (items && !searching ? t("picker.none", "Nothing found") : t("picker.loading", "Loading…"));
  return (
    <CommandDialog
      open
      onOpenChange={(on) => !on && open.set(undefined)}
      title={t(...picker.title)}
      description={t(...picker.placeholder)}
      // near the top, so that it stays in place as the list shortens and above a phone's keyboard
      className="top-[8dvh] max-h-[84dvh] translate-y-0 [&>button]:hidden"
      shouldFilter={false}
      value={at}
      onValueChange={(id) => setAt(moved.current ? id : first)}
    >
      <CommandInput
        value={query}
        onKeyDown={(e) => {
          if (/^(Arrow(Up|Down)|Home|End)$/.test(e.key) || e.ctrlKey) moved.current = true;
        }}
        onValueChange={(typed) => {
          moved.current = false;
          setQuery(typed);
          setAt(first);
        }}
        placeholder={t(...picker.placeholder)}
      />
      <CommandList
        className="max-h-[min(24rem,60dvh)] p-1"
        onPointerMoveCapture={() => {
          moved.current = true;
        }}
      >
        <CommandEmpty>{none}</CommandEmpty>
        {shown.map((item) => (
          <CommandItem key={item.id} value={item.id} onSelect={() => choose(item)}>
            {icons ? (
              <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
                {item.icon ? <Icon name={item.icon} /> : null}
              </span>
            ) : null}
            <span className="max-w-full shrink-0 truncate">{item.label}</span>
            {item.detail ? (
              <span className="min-w-0 truncate text-muted-foreground">{item.detail}</span>
            ) : null}
            {item.hint ? <CommandShortcut>{item.hint}</CommandShortcut> : null}
          </CommandItem>
        ))}
      </CommandList>
      {note ? <p className="px-3 py-2 text-xs text-muted-foreground">{t(...note)}</p> : null}
    </CommandDialog>
  );
}
