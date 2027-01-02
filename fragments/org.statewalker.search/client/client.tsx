// The search fragment's client half (statewalker/statewalker-root#862): SearchPanel, a component
// of webrun-views-react's tree that draws the search view's data model with the shadcn kit: the
// query (everywhere, or under a folder), and the blocks found, each with its document, its lines
// and its snippet, opening the document in its editor; or, by a pattern, the lines that it matches. With no words typed it lists what a search
// reads: each project, its files read, and those left out with why. The tab is the view type's (its title and
// icon), not the client half's.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import {
  askOn,
  openFile,
  runCommand,
  runOn,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import { Button, Icon, Input, ScrollArea, Toggle } from "@statewalker/core.ui.view-shadcn";
import { isNote, plainLine } from "@statewalker/system.files/addresses";
import { type FoundThing, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  type Hit,
  INDEXES_PANEL,
  type IndexStatus,
  type LineFound,
  SEARCH_HITS,
  SEARCH_LINES,
  SEARCH_PANEL,
  Status,
  Unread,
  type UnreadFiles,
} from "../src/api.js";
import { IndexesPanel } from "./indexes.js";
import { Lines, marked, SearchLines } from "./lines.js";
import {
  asMember,
  fill,
  foundAs,
  type Labels,
  LeftOut,
  placeOf,
  readyPatterns,
  startAsking,
  wordsPattern,
} from "./shared.js";

export { SearchLines };

/** The documents that a search reads as Markdown: Word, slides, tables, PDF, web pages, e-books. */
const READ_AS_MARKDOWN = /\.(docx|dotx|pptx|potx|xlsx|xltx|pdf|epub|html?)$/i;
/** A table's row without its bars; the line under its head is none of its words. */
const plainRow = (line: string) =>
  /^[\s|:-]*$/.test(line)
    ? ""
    : line.replace(/^\s*\|\s*|\s*\|\s*$/g, "").replace(/\s+\|\s+/g, " · ");

/** A block's words as its page shows them. */
const snippetOf = ({ path, snippet }: Hit) =>
  READ_AS_MARKDOWN.test(path)
    ? snippet
        .split("\n")
        .map((line) => plainRow(plainLine(line)))
        .filter(Boolean)
        .join("\n")
    : isNote(path)
      ? snippet.split("\n").map(plainLine).join("\n")
      : snippet;

type Reading = UnreadFiles & { documents: number; indexed?: number; meaning?: number };

/** How often the page asks again while search by meaning is being prepared (ms). */
const PREPARING_MS = 2000;
const preparing = (r: Reading) => r.meaning !== undefined && r.meaning < r.documents;

/** What a search reads, project by project, as the member sees it. */
async function readingOf(run: ClientContext["run"]): Promise<Reading[]> {
  const [{ indexes }, unread] = (await Promise.all([run(Status.id, {}), run(Unread.id, {})])) as [
    { indexes: IndexStatus[] },
    { indexes: UnreadFiles[] },
  ];
  const left = new Map(unread.indexes.map((u) => [u.project, u]));
  return indexes.map(({ project, documents, indexed, meaning }) => {
    const { files = [], total = 0, partial = false } = left.get(project) ?? {};
    return {
      project,
      documents,
      ...(indexed ? { indexed } : {}),
      ...(meaning !== undefined ? { meaning } : {}),
      files,
      total,
      partial,
    };
  });
}

/** A project as a search reads it: its files read, those left out, and reading it again. */
function ReadingItem({
  item,
  labels,
  busy,
  again,
}: {
  item: Reading;
  labels: Labels;
  /** It is being read again. */
  busy: boolean;
  /** None for a member who only reads. */
  again?: () => void;
}) {
  const name = item.project.replace(/^resource:\/\//, "");
  const read = item.indexed
    ? `${fill(labels.read, { count: item.documents })} · ${fill(labels.checked, { when: new Date(item.indexed).toLocaleString(document.documentElement.lang || undefined) })}`
    : labels.notYet;
  const progress = preparing(item)
    ? ` · ${fill(labels.meaning, { count: item.meaning, total: item.documents })}`
    : "";
  return (
    <div className="flex flex-col gap-2 py-1">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium">{name}</h3>
          <p className="text-sm text-muted-foreground">
            {read}
            {progress}
          </p>
        </div>
        {again && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-label={`${labels.again} ${name}`}
            onClick={again}
          >
            <Icon name="refresh-cw" plain className={busy ? "animate-spin" : undefined} />
            {labels.again}
          </Button>
        )}
      </div>
      <LeftOut {...item} labels={labels} />
    </div>
  );
}

/** What a search found, each opening its document at its place, the words searched marked. */
function Hits({
  results,
  query,
  labels,
  reader,
}: {
  results: Hit[];
  query: string;
  labels: Labels;
  reader: boolean;
}) {
  const ways = results.some((hit) => hit.by?.some((by) => by !== "words"));
  const several = new Set(results.map((hit) => hit.project)).size > 1;
  return (
    <ul className="flex flex-col">
      {results.map((hit) => {
        const words = wordsPattern(query, hit.by?.includes("parts"));
        return (
          <li key={`${hit.uri}#${hit.key}`}>
            <button
              type="button"
              // no editor opens for a member who only reads: what was found is here
              disabled={reader}
              className="flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-start text-sm enabled:hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              aria-label={`${labels.open} ${hit.path}: ${hit.summary ? labels.summary : hit.title}`}
              onClick={(e) =>
                void openFile(hit.uri, {
                  // a summary is of all of it
                  ...(hit.summary
                    ? {}
                    : { place: { ...hit, section: hit.key, ...foundAs(words, hit.snippet) } }),
                  newTab: e.ctrlKey || e.metaKey,
                })
              }
            >
              <span className="truncate font-medium">
                {hit.summary ? labels.summary : marked(hit.title, words)}
              </span>
              <span className="truncate text-xs text-muted-foreground" title={hit.uri}>
                {[
                  // the project only where the results are of several
                  several ? hit.uri.replace(/^resource:\/\//, "") : hit.path,
                  // a part of a recording is called by its time
                  ...(hit.time === undefined ? placeOf(hit, labels) : []),
                  // said only where there are several ways to find
                  ...(ways
                    ? [
                        hit.by
                          .map(
                            (by) =>
                              ({
                                words: labels.byWords,
                                parts: labels.byParts,
                                meaning: labels.byMeaning,
                              })[by],
                          )
                          .join(" + "),
                      ]
                    : []),
                ].join(" · ")}
              </span>
              <span className="line-clamp-3 break-words text-muted-foreground">
                {marked(snippetOf(hit), words)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What a search answered, where a call shows it. */
export function SearchHits({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const results = (model.result as { results?: Hit[] } | undefined)?.results ?? [];
  if (!results.length) return <p className="text-sm text-muted-foreground">{labels.none}</p>;
  const query = String((model.args as { query?: string } | undefined)?.query ?? "");
  return <Hits results={results} query={query} labels={labels} reader={model.reader === true} />;
}

/** What was found that is no file (a chat, a todo), each opened by its own command. */
function Things({
  things,
  labels,
  open,
}: {
  things: FoundThing[];
  labels: Labels;
  open: (thing: FoundThing) => void;
}) {
  return (
    <section aria-label={labels.things}>
      <h2 className="px-2 font-medium text-sm">{labels.things}</h2>
      <ul className="flex flex-col">
        {things.map((thing, at) => {
          const { title, kind, icon, detail } = thing;
          return (
            <li key={at}>
              <button
                type="button"
                className="flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-start text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                aria-label={`${labels.open} ${kind}: ${title}`}
                onClick={() => open(thing)}
              >
                {icon && <Icon name={icon} className="mt-0.5 size-4 shrink-0" />}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate font-medium">{title}</span>
                  <span className="truncate text-muted-foreground text-xs">
                    {[kind, detail].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What is searched: the words or the pattern, and where. */
type Asks = { query: string; under: string; byPattern: boolean; matchCase: boolean };
const sameAsks = (a: Asks, b: Asks) =>
  a.query === b.query &&
  a.under.trim() === b.under.trim() &&
  a.byPattern === b.byPattern &&
  // words have no case
  (!a.byPattern || a.matchCase === b.matchCase);

export function SearchPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const results = (model.results ?? null) as Hit[] | null;
  const lines = (model.lines ?? null) as LineFound[] | null;
  const things = (model.things ?? []) as FoundThing[];
  const reader = model.reader === true;
  // what is typed, until another search was asked for meanwhile
  const asks: Asks = {
    query: String(model.query ?? ""),
    under: String(model.under ?? ""),
    byPattern: model.byPattern === true,
    matchCase: model.matchCase === true,
  };
  const of = JSON.stringify(asks);
  const [typed, setTyped] = useViewState(
    surfaceId,
    "typed",
    { ...asks, of },
    (kept) => (kept as { of?: string } | null)?.of === of,
  );
  const { query, under, byPattern, matchCase } = typed;
  // the last search of this page: shown as running before the runtime says so
  const [sent, setSent] = useState<(Asks & { turn: string; ended: boolean }) | null>(null);
  const turn = String(model.turn ?? "");
  const begun = sent?.turn === turn;
  const waiting = !!sent && !sent.ended && !begun;
  const busy = waiting || model.busy === true;
  /** What the list answers, or will. */
  const shown: Asks = sent && (begun || waiting) ? sent : asks;
  // typed since: what was found is of other words
  const changed = !sameAsks(typed, shown);
  // a search asked for elsewhere (another page of the member): its words, with its results; its
  // folder comes with the answer only. No turn is a runtime started again: what is typed stays
  const last = useRef({ turn, of, asks });
  useEffect(() => {
    const before = last.current;
    if (before.turn === turn && before.of === of) return;
    last.current = { turn, of, asks };
    if (!turn || begun || waiting) return;
    if (before.turn !== turn || sameAsks(typed, before.asks)) setTyped({ ...asks, of });
  });
  const back = () => setTyped({ ...shown, of });
  const setQuery = (query: string) => setTyped((last) => ({ ...last, query, of }));
  const setUnder = (under: string) => setTyped((last) => ({ ...last, under, of }));
  const run = (name: string, context: object = {}) => runOn(client, surfaceId, name, context);
  const [reading, setReading] = useState<Reading[] | null>(null);
  const [turned, setTurned] = useState(0);
  const [failed, setFailed] = useState("");
  const asked = useRef(0);
  const idle = !query.trim();
  const reread = Number(model.reread ?? 0);
  // asked by the page, as its member, each time the words are cleared and after a project was read
  // again; never in the view's data, which an agent of the member may receive too
  useEffect(() => {
    const ask = asMember();
    if (!idle || !ask) return;
    const turn = ++asked.current;
    const latest = (then: () => void) => turn === asked.current && then();
    readingOf(ask).then(
      (found) =>
        latest(() => {
          setReading(found);
          setFailed("");
        }),
      (e) => latest(() => setFailed(String(e?.message ?? e))),
    );
    return () => {
      asked.current++;
    };
  }, [idle, reread, turned]);
  // the vectors are made in the background: asked again until all are there
  useEffect(() => {
    if (!idle || !reading?.some(preparing)) return;
    const timer = setTimeout(() => setTurned((n) => n + 1), PREPARING_MS);
    return () => clearTimeout(timer);
  }, [idle, reading]);
  const search = (how: Partial<Asks> = {}) => {
    const now = { query, under, byPattern, matchCase, ...how };
    // the same again while it runs brings nothing sooner
    if (!now.query.trim() || (sent && !sent.ended && sameAsks(now, sent))) return;
    // (no randomUUID on a page without https)
    const turn = `${Date.now()}-${Math.random()}`;
    setTyped({ ...now, of });
    setSent({ ...now, turn, ended: false });
    const ended = () => setSent((last) => (last?.turn === turn ? { ...last, ended: true } : last));
    const { byPattern: lines, matchCase: exact, ...words } = now;
    askOn(client, surfaceId, "search", {
      ...words,
      turn,
      ...(lines ? { byPattern: lines, matchCase: exact } : {}),
    }).then(ended, ended);
  };
  /** Another place to search: what is typed is searched there at once. */
  const searchUnder = (where: string) => {
    setUnder(where);
    search({ under: where });
  };
  /** Another way to search: what is typed is searched so at once. */
  const choose = (choice: { byPattern?: boolean; matchCase?: boolean }) => {
    setTyped((last) => ({ ...last, ...choice, of }));
    search(choice);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    search();
  };
  /** Escape: the search before, with what it found. */
  const bringBack = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.nativeEvent.isComposing || !changed || !shown.query) return;
    e.preventDefault();
    e.stopPropagation();
    back();
  };
  // the project worked in: one press searches it alone, another everywhere again
  const current = String(model.current ?? "");
  const inCurrent = !!current && under.trim().replace(/\/+$/, "") === current;
  const found = !idle && !busy && !changed;
  const problem = String(((idle || found) && model.status) || (idle && failed) || "");
  const nothingYet = results === null && lines === null && !(changed && shown.query);
  const queryLabel = byPattern ? labels.patternQuery : labels.query;
  return (
    // a scroll area lays its content out as a table, as wide as its longest line
    <ScrollArea className="h-full [&>div>div]:!block">
      <div className="flex flex-col gap-3 p-1">
        <form className="flex flex-wrap items-center gap-2" onSubmit={submit} onKeyDown={bringBack}>
          <Input
            className="min-w-48 flex-1"
            value={query}
            placeholder={queryLabel}
            aria-label={queryLabel}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button type="submit" disabled={idle}>
            <Icon name="search" plain />
            {labels.search}
          </Button>
          <div className="flex w-full flex-wrap gap-2">
            <Toggle
              size="sm"
              variant="outline"
              pressed={byPattern}
              onPressedChange={(on) => choose({ byPattern: on })}
            >
              <span aria-hidden className="font-mono">
                .*
              </span>
              {labels.pattern}
            </Toggle>
            {byPattern && (
              <Toggle
                size="sm"
                variant="outline"
                pressed={matchCase}
                onPressedChange={(on) => choose({ matchCase: on })}
              >
                <span aria-hidden className="font-mono">
                  Aa
                </span>
                {labels.matchCase}
              </Toggle>
            )}
            {current && (
              <Toggle
                size="sm"
                variant="outline"
                pressed={inCurrent}
                onPressedChange={(on) => searchUnder(on ? current : "")}
              >
                <Icon name="folder" plain />
                {fill(labels.onlyIn, { project: current.slice(current.lastIndexOf("/") + 1) })}
              </Toggle>
            )}
          </div>
          <Input
            className="w-full"
            value={under}
            placeholder={labels.under}
            aria-label={labels.under}
            onChange={(e) => setUnder(e.target.value)}
          />
        </form>
        {busy && !changed && (
          <p role="status" className="flex items-center gap-2 px-2 text-muted-foreground text-sm">
            <Icon name="refresh-cw" plain className="size-4 animate-spin" />
            {labels.searching}
          </p>
        )}
        {changed && shown.query && (
          <Button type="button" size="sm" variant="ghost" className="self-start" onClick={back}>
            <Icon name="undo-2" plain />
            <span className="truncate">{fill(labels.back, { query: shown.query })}</span>
            <kbd className="text-muted-foreground text-xs">Esc</kbd>
          </Button>
        )}
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
        {(idle || (nothingYet && !busy)) && (
          <p className="text-sm text-muted-foreground">
            {byPattern ? labels.patternHint : labels.empty}
          </p>
        )}
        {byPattern && idle && (
          <div className="flex flex-wrap gap-2">
            {Object.entries(readyPatterns(document.documentElement.lang)).map(([id, pattern]) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => search({ query: pattern })}
              >
                {labels[`ready.${id}`]}
              </Button>
            ))}
          </div>
        )}
        {idle && reading && reading.length > 0 && (
          <section aria-label={labels.reading} className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">{labels.reading}</h2>
            <p className="text-sm text-muted-foreground">{labels.readingHint}</p>
            {reading.map((item) => (
              <ReadingItem
                key={item.project}
                item={item}
                labels={labels}
                busy={model.rereading === item.project}
                again={reader ? undefined : () => run("read", { project: item.project })}
              />
            ))}
          </section>
        )}
        {found && asks.under && (results ?? lines)?.length === 0 && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            {fill(labels.noneUnder, { folder: asks.under })}
            <Button size="sm" variant="outline" onClick={() => searchUnder("")}>
              {labels.everywhere}
            </Button>
          </p>
        )}
        {found && things.length > 0 && (
          <Things
            things={things}
            labels={labels}
            open={({ command, args = {} }) => runCommand(client, WORKBENCH_VIEW, { command, args })}
          />
        )}
        {found && things.length > 0 && !!results?.length && (
          <h2 className="px-2 font-medium text-sm">{labels.inFiles}</h2>
        )}
        {found && results?.length === 0 && !things.length && (
          <p className="text-sm text-muted-foreground">
            {labels.none} {labels.noneHint}
          </p>
        )}
        {found && results && results.length > 0 && (
          <Hits results={results} query={asks.query} labels={labels} reader={reader} />
        )}
        {found && lines && (
          <Lines
            lines={lines}
            partial={model.partial === true}
            // as they were searched, whatever was typed since
            pattern={asks.query}
            matchCase={asks.matchCase}
            labels={labels}
            reader={reader}
          />
        )}
      </div>
    </ScrollArea>
  );
}

/** Registers the components; a view's tab (its title and icon) comes with its view type. */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SEARCH_PANEL, SearchPanel);
  renderer.component?.(SEARCH_HITS, SearchHits);
  renderer.component?.(SEARCH_LINES, SearchLines);
  renderer.component?.(INDEXES_PANEL, IndexesPanel);
}

/** Keeps how to run a command, for what the panels ask as their member. */
export function start(context: ClientContext): void {
  startAsking(context.run);
}
