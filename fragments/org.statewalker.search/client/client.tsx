// The search fragment's client half (statewalker/statewalker-root#862): SearchPanel, a component
// of webrun-views-react's tree that draws the search view's data model with the shadcn kit: the
// query (everywhere, or under a folder), and the blocks found, each with its document, its lines
// and its snippet, opening the document in its editor. With no words typed it lists what a search
// reads: each project, its files read, and those left out with why. The tab is the view type's (its title and
// icon), not the client half's.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { openFile, runOn, useModel, useViewState } from "@statewalker/core.shell.browser";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icon,
  Input,
  ScrollArea,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  type Hit,
  type IndexStatus,
  SEARCH_HITS,
  SEARCH_PANEL,
  Status,
  Unread,
  type UnreadFiles,
} from "../src/api.js";

type Labels = Record<string, string>;

type Reading = UnreadFiles & { documents: number; indexed?: number; meaning?: number };

/** How often the page asks again while search by meaning is being prepared (ms). */
const PREPARING_MS = 2000;
const preparing = (r: Reading) => r.meaning !== undefined && r.meaning < r.documents;

/** Runs a command as the page's member; held from the page's start. */
let runCommand: ClientContext["run"] | undefined;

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

/** `{name}` in a label, filled. */
const fill = (label: string | undefined, params: Record<string, unknown>) =>
  String(label ?? "").replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );

/** Where a section is in its file: its lines, its page, its slide, or its sheet and rows. */
function placeOf(hit: Hit, labels: Labels): string[] {
  if (hit.page) return [fill(labels.page, { page: hit.page })];
  if (hit.slide) return [fill(labels.slide, { slide: hit.slide })];
  if (hit.sheet !== undefined)
    return hit.startRow
      ? [fill(labels.rows, { sheet: hit.sheet, start: hit.startRow, end: hit.endRow })]
      : [hit.sheet];
  return hit.startLine ? [fill(labels.lines, { start: hit.startLine, end: hit.endLine })] : [];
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
    ? `${fill(labels.read, { count: item.documents })} · ${fill(labels.checked, { when: new Date(item.indexed).toLocaleString() })}`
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
      {(item.total > 0 || item.partial) && (
        <div className="flex flex-col gap-2 text-sm text-muted-foreground">
          {item.partial && <p>{labels.partial}</p>}
          {item.total > 0 && (
            <Collapsible>
              <CollapsibleTrigger asChild>
                <Button type="button" size="sm" variant="outline">
                  {fill(labels.unread, { count: item.total })}
                  <Icon name="chevron-down" plain />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="flex flex-col gap-1 pt-2">
                  {item.files.map((f) => (
                    <li key={f.path} className="flex flex-wrap justify-between gap-x-3">
                      <span className="min-w-0 break-all text-foreground">{f.path}</span>
                      <span>{labels[f.reason]}</span>
                    </li>
                  ))}
                  {item.total > item.files.length && (
                    <li>{fill(labels.more, { count: item.total - item.files.length })}</li>
                  )}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}
    </div>
  );
}

/** What a search found, each opening its document at its place. */
function Hits({ results, labels, reader }: { results: Hit[]; labels: Labels; reader: boolean }) {
  const ways = results.some((hit) => hit.by?.some((by) => by !== "words"));
  const several = new Set(results.map((hit) => hit.project)).size > 1;
  return (
    <ul className="flex flex-col">
      {results.map((hit) => (
        <li key={`${hit.uri}#${hit.key}`}>
          <button
            type="button"
            // no editor opens for a member who only reads: what was found is here
            disabled={reader}
            className="flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-start text-sm enabled:hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
            aria-label={`${labels.open} ${hit.path}: ${hit.title}`}
            onClick={(e) =>
              void openFile(hit.uri, {
                place: { ...hit, section: hit.key },
                newTab: e.ctrlKey || e.metaKey,
              })
            }
          >
            <span className="truncate font-medium">{hit.title}</span>
            <span className="truncate text-xs text-muted-foreground" title={hit.uri}>
              {[
                // the project only where the results are of several
                several ? hit.uri.replace(/^resource:\/\//, "") : hit.path,
                ...placeOf(hit, labels),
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
            <span className="line-clamp-3 break-words text-muted-foreground">{hit.snippet}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What a search answered, where a call shows it. */
export function SearchHits({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const results = (model.result as { results?: Hit[] } | undefined)?.results ?? [];
  if (!results.length) return <p className="text-sm text-muted-foreground">{labels.none}</p>;
  return <Hits results={results} labels={labels} reader={model.reader === true} />;
}

export function SearchPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const results = (model.results ?? null) as Hit[] | null;
  const busy = model.busy === true;
  const reader = model.reader === true;
  // what is typed, until another search was asked for meanwhile
  const asks = { query: String(model.query ?? ""), under: String(model.under ?? "") };
  const of = JSON.stringify(asks);
  const [typed, setTyped] = useViewState(
    surfaceId,
    "typed",
    { ...asks, of },
    (kept) => (kept as { of?: string } | null)?.of === of,
  );
  const { query, under } = typed;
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
    if (!idle || !runCommand) return;
    const turn = ++asked.current;
    const latest = (then: () => void) => turn === asked.current && then();
    readingOf(runCommand).then(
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
  const search = (e?: FormEvent) => {
    e?.preventDefault();
    if (!query.trim() || busy) return;
    run("search", { query, under });
  };
  return (
    // a scroll area lays its content out as a table, as wide as its longest line
    <ScrollArea className="h-full [&>div>div]:!block">
      <div className="flex flex-col gap-3 p-1">
        <form className="flex flex-wrap items-center gap-2" onSubmit={search}>
          <Input
            className="min-w-48 flex-1"
            value={query}
            placeholder={labels.query}
            aria-label={labels.query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button type="submit" disabled={busy || !query.trim()}>
            <Icon name="search" plain />
            {labels.search}
          </Button>
          <Input
            className="w-full"
            value={under}
            placeholder={labels.under}
            aria-label={labels.under}
            onChange={(e) => setUnder(e.target.value)}
          />
        </form>
        {busy && <p className="animate-pulse text-sm text-muted-foreground">{labels.searching}</p>}
        {model.status || (idle && failed) ? (
          <p role="alert" className="text-sm text-destructive">
            {String(model.status || failed)}
          </p>
        ) : null}
        {(results === null || idle) && !busy && (
          <p className="text-sm text-muted-foreground">{labels.empty}</p>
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
        {!idle && results?.length === 0 && (
          <p className="text-sm text-muted-foreground">{labels.none}</p>
        )}
        {!idle && results && results.length > 0 && (
          <Hits results={results} labels={labels} reader={reader} />
        )}
      </div>
    </ScrollArea>
  );
}

/** Registers SearchPanel and SearchHits; the view's tab (its title and icon) comes with its view type. */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SEARCH_PANEL, SearchPanel);
  renderer.component?.(SEARCH_HITS, SearchHits);
}

/** Keeps how to run a command, for what the panel asks as its member. */
export function start(context: ClientContext): void {
  runCommand = context.run;
}
