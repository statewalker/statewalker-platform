// The search fragment's client half (statewalker/statewalker-root#862): SearchPanel, a component
// of webrun-views-react's tree that draws the search view's data model with the shadcn kit: the
// query (everywhere, or under a folder), and the blocks found, each with its document, its lines
// and its snippet, opening the document in its editor. With no words typed it lists what a search
// reads: each project, its files read, and those left out with why. The tab is the view type's (its title and
// icon), not the client half's.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel } from "@statewalker/core.shell.browser";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icon,
  Input,
  ScrollArea,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { type Hit, SEARCH_PANEL, Status, Unread, type UnreadFiles } from "../src/api.js";

type Labels = Record<string, string>;

type Reading = UnreadFiles & { documents: number; indexed?: number };

/** Runs a command as the page's member; held from the page's start. */
let runCommand: ClientContext["run"] | undefined;

/** What a search reads, project by project, as the member sees it. */
async function readingOf(run: ClientContext["run"]): Promise<Reading[]> {
  const [{ indexes }, unread] = (await Promise.all([run(Status.id, {}), run(Unread.id, {})])) as [
    { indexes: { project: string; documents: number; indexed?: number }[] },
    { indexes: UnreadFiles[] },
  ];
  const left = new Map(unread.indexes.map((u) => [u.project, u]));
  return indexes.map(({ project, documents, indexed }) => {
    const { files = [], total = 0, partial = false } = left.get(project) ?? {};
    return { project, documents, ...(indexed ? { indexed } : {}), files, total, partial };
  });
}

/** `{name}` in a label, filled. */
const fill = (label: string | undefined, params: Record<string, unknown>) =>
  String(label ?? "").replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );

/** A project as a search reads it: its files read, those left out, and reading it again. */
function ReadingCard({
  item,
  labels,
  busy,
  again,
}: {
  item: Reading;
  labels: Labels;
  /** It is being read again. */
  busy: boolean;
  again: () => void;
}) {
  const name = item.project.replace(/^resource:\/\//, "");
  const read = item.indexed
    ? `${fill(labels.read, { count: item.documents })} · ${fill(labels.checked, { when: new Date(item.indexed).toLocaleString() })}`
    : labels.notYet;
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle className="truncate text-sm">{name}</CardTitle>
          <CardDescription>{read}</CardDescription>
        </div>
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
      </CardHeader>
      {(item.total > 0 || item.partial) && (
        <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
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
        </CardContent>
      )}
    </Card>
  );
}

export function SearchPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const results = (model.results ?? null) as Hit[] | null;
  const busy = model.busy === true;
  const [query, setQuery] = useState(String(model.query ?? ""));
  const [under, setUnder] = useState(String(model.under ?? ""));
  const run = (name: string, context: object = {}) => runOn(client, surfaceId, name, context);
  const [reading, setReading] = useState<Reading[] | null>(null);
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
  }, [idle, reread]);
  const search = (e?: FormEvent) => {
    e?.preventDefault();
    if (!query.trim() || busy) return;
    run("search", { query, under });
  };
  return (
    <ScrollArea className="h-full">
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
              <ReadingCard
                key={item.project}
                item={item}
                labels={labels}
                busy={model.rereading === item.project}
                again={() => run("read", { project: item.project })}
              />
            ))}
          </section>
        )}
        {!idle && results?.length === 0 && (
          <p className="text-sm text-muted-foreground">{labels.none}</p>
        )}
        {!idle && results && results.length > 0 && (
          <ul className="flex flex-col gap-2">
            {results.map((hit) => (
              <li key={`${hit.uri}#${hit.key}`}>
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="truncate text-sm">{hit.title}</CardTitle>
                      <CardDescription className="truncate">
                        {`${hit.path} · ${fill(labels.lines, { start: hit.startLine, end: hit.endLine })}`}
                      </CardDescription>
                    </div>
                    <Badge variant="secondary" className="shrink-0">
                      {hit.project.replace(/^resource:\/\//, "")}
                    </Badge>
                  </CardHeader>
                  <CardContent className="flex items-start justify-between gap-2">
                    <p className="text-sm text-muted-foreground">{hit.snippet}</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`${labels.open} ${hit.path}`}
                      onClick={() => run("open", { uri: hit.uri })}
                    >
                      <Icon name="external-link" plain />
                      {labels.open}
                    </Button>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ScrollArea>
  );
}

/** Registers SearchPanel; the view's tab (its title and icon) comes with its view type. */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SEARCH_PANEL, SearchPanel);
}

/** Keeps how to run a command, for what the panel asks as its member. */
export function start(context: ClientContext): void {
  runCommand = context.run;
}
