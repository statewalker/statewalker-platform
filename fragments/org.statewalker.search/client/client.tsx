// The search fragment's client half (statewalker/statewalker-root#862): SearchPanel, a component
// of webrun-views-react's tree that draws the search view's data model with the shadcn kit: the
// query (everywhere, or under a folder), and the blocks found, each with its document, its lines
// and its snippet, opening the document in its editor.

import type { ClientRenderer } from "@statewalker/core.kernel/client";
import { runOn, useModel } from "@statewalker/core.workbench.view-shadcn";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Icon,
  Input,
  ScrollArea,
} from "@statewalker/ui.view.shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, useState } from "react";
import { type Hit, SEARCH_PANEL, SEARCH_VIEW_PREFIX } from "../src/api.js";

type Labels = Record<string, string>;

/** `{name}` in a label, filled. */
const fill = (label: string | undefined, params: Record<string, unknown>) =>
  String(label ?? "").replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );

export function SearchPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const results = (model.results ?? null) as Hit[] | null;
  const busy = model.busy === true;
  const [query, setQuery] = useState(String(model.query ?? ""));
  const [under, setUnder] = useState(String(model.under ?? ""));
  const run = (name: string, context: object = {}) => runOn(client, surfaceId, name, context);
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
        {model.status ? (
          <p role="alert" className="text-sm text-destructive">
            {String(model.status)}
          </p>
        ) : null}
        {results === null && !busy && (
          <p className="text-sm text-muted-foreground">{labels.empty}</p>
        )}
        {results?.length === 0 && <p className="text-sm text-muted-foreground">{labels.none}</p>}
        {results && results.length > 0 && (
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

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SEARCH_PANEL, SearchPanel);
  renderer.surface?.({
    match: (id) => id.startsWith(SEARCH_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Search"),
    icon: "search",
    zone: "main",
  });
}
