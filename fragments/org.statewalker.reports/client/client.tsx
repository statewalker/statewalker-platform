// The reports' client half: a collection, what can be made of it, what is being made, and the
// reports there are. It asks with commands, as the page's member.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import {
  type Missing,
  MissingNote,
  openFile,
  runOn,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Input,
  ScrollArea,
} from "@statewalker/core.ui.view-shadcn";
import { ListCollections } from "@statewalker/fragment.collections/api";
import { CancelJob } from "@statewalker/system.jobs/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ForgetReport,
  type Format,
  ListRecipes,
  ListReports,
  MakeReport,
  REPORTS_PANEL,
  type Recipe,
  RemakeReport,
  RemoveReport,
  type Report,
  RetryReport,
  SaveReportAs,
} from "../src/api.js";

/** Runs a command as the page's member; held from the page's start. */
let run: ClientContext["run"] | undefined;
const messageOf = (e: unknown) => String((e as Error)?.message ?? e);
const isText = (value: unknown) => typeof value === "string";

/** How soon the reports are asked for again while one is being made (ms). */
const MAKING_MS = 3000;

interface Listed {
  reports: Report[];
  making: { job: string; title: string; uri: string }[];
  failed?: { job: string; title: string; error: string }[];
}

const SELECT =
  "h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ReportsPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Record<string, string>;
  const [chosen, choose] = useViewState<string>(surfaceId, "collection", "", isText);
  const [about, setAbout] = useViewState<string>(surfaceId, "about", "", isText);
  const [collections, setCollections] = useState<{ uri: string; title: string }[]>();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [listed, setListed] = useState<Listed>();
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  const collection = collections?.some((c) => c.uri === chosen) ? chosen : "";

  const ask = useCallback(async <T,>(command: { id: string }, input: object = {}) => {
    try {
      return (await run?.(command.id, input)) as T;
    } catch (e) {
      setFailed(messageOf(e));
      return undefined;
    }
  }, []);
  const reload = useCallback(async () => {
    const turn = ++asked.current;
    const now = await ask<Listed>(ListReports);
    if (now && turn === asked.current) setListed(now);
  }, [ask]);
  const { rev } = model;
  useEffect(() => {
    void ask<{ collections: { uri: string; title: string }[] }>(ListCollections).then((a) => {
      if (!a) return;
      setCollections(a.collections);
    });
    void reload();
  }, [ask, reload, rev]);
  useEffect(() => {
    void ask<{ recipes: Recipe[] }>(ListRecipes).then((a) => a && setRecipes(a.recipes));
    return () => {
      asked.current++;
    };
  }, [ask]);
  const making = !!listed?.making.length;
  useEffect(() => {
    if (!making) return;
    // the next question waits for the last answer
    let timer: ReturnType<typeof setTimeout>;
    let over = false;
    const next = () => {
      timer = setTimeout(async () => {
        await reload();
        if (!over) next();
      }, MAKING_MS);
    };
    next();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [making, reload]);

  const start = async (command: { id: string }, input: object) => {
    setBusy(true);
    setFailed("");
    await ask(command, input);
    await reload();
    setBusy(false);
  };
  const saveAs = async (report: string, format: Format) => {
    setBusy(true);
    setFailed("");
    const made = await ask<{ uri: string }>(SaveReportAs, { report, format });
    setBusy(false);
    if (made) void openFile(made.uri);
  };
  const formats = (Array.isArray(model.formats) ? model.formats : []) as Format[];
  // the one chosen, else the first there is
  const from = collection || collections?.[0]?.uri || "";
  const titles = new Map(collections?.map((c) => [c.uri, c.title]));
  return (
    <ScrollArea className="h-full [&>div>div]:!block">
      <div className="flex flex-col gap-3 p-1">
        {collections && !collections.length && (
          <p className="text-sm text-muted-foreground">{labels.noCollections}</p>
        )}
        {model.reader !== true && !!collections?.length && (
          <div className="flex flex-col gap-2">
            <MissingNote
              missing={model.missing as Missing | null}
              onAct={() => void runOn(client, surfaceId, "choose", {})}
            />
            <select
              className={SELECT}
              aria-label={labels.collection}
              value={from}
              onChange={(e) => choose(e.target.value)}
            >
              {collections.map(({ uri, title }) => (
                <option key={uri} value={uri}>
                  {title}
                </option>
              ))}
            </select>
            <Input
              value={about}
              maxLength={1000}
              placeholder={labels.about}
              aria-label={labels.about}
              onChange={(e) => setAbout(e.target.value)}
            />
            <ul className="flex flex-col">
              {recipes.map(({ id, title, description }) => (
                <li key={id} className="flex items-center justify-between gap-2 px-2 py-1">
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{title}</span>
                    {description && (
                      <span className="block text-muted-foreground text-xs">{description}</span>
                    )}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`${labels.make}: ${title}`}
                    disabled={busy || !!model.missing}
                    onClick={() =>
                      void start(MakeReport, {
                        collection: from,
                        recipe: id,
                        ...(about.trim() && { about: about.trim() }),
                      })
                    }
                  >
                    {labels.make}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {failed}
          </p>
        )}
        <h2 className="border-t pt-3 font-medium text-sm">{labels.all}</h2>
        {!listed && !failed && <p className="text-sm text-muted-foreground">{labels.loading}</p>}
        {listed && !listed.reports.length && !making && !listed.failed?.length && (
          <p className="text-sm text-muted-foreground">{labels.none}</p>
        )}
        <ul className="flex flex-col">
          {listed?.making.map(({ job, title }) => (
            <li key={job} className="flex items-center justify-between gap-2 px-2 py-1">
              <span className="min-w-0">
                <span className="block truncate text-sm">{title}</span>
                <span className="block text-muted-foreground text-xs">{labels.making}</span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void start(CancelJob, { job })}
              >
                {labels.stop}
              </Button>
            </li>
          ))}
          {listed?.failed?.map(({ job, title, error }) => (
            <li key={job} className="flex items-center justify-between gap-2 px-2 py-1">
              <span className="min-w-0">
                <span className="block truncate text-sm">{title}</span>
                <span className="block break-words text-destructive text-xs">
                  {(labels.failed ?? "").replace("{error}", () => error)}
                </span>
              </span>
              {model.reader !== true && (
                <span className="flex shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`${labels.retry}: ${title}`}
                    disabled={busy}
                    onClick={() => void start(RetryReport, { job })}
                  >
                    {labels.retry}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    title={labels.remove}
                    aria-label={`${labels.remove}: ${title}`}
                    disabled={busy}
                    onClick={() => void start(ForgetReport, { job })}
                  >
                    <Icon name="x" plain />
                  </Button>
                </span>
              )}
            </li>
          ))}
          {listed?.reports.map(({ uri, title, collection: of, state, table }) => (
            <li key={uri} className="flex items-center gap-1">
              <button
                type="button"
                title={uri}
                className="flex min-w-0 flex-1 flex-col rounded-md px-2 py-1.5 text-start hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                onClick={(e) => void openFile(uri, { newTab: e.ctrlKey || e.metaKey })}
              >
                <span className="w-full truncate text-sm">{title}</span>
                {state !== "current" && (
                  <span className="text-muted-foreground text-xs">{labels[state]}</span>
                )}
              </button>
              {model.reader !== true && !!formats.length && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title={labels.saveAs}
                      aria-label={`${labels.saveAs}: ${title}`}
                      disabled={busy}
                    >
                      <Icon name="download" plain />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {formats
                      .filter((format) => format !== "xlsx" || table)
                      .map((format) => (
                        <DropdownMenuItem key={format} onSelect={() => void saveAs(uri, format)}>
                          {labels[format]}
                        </DropdownMenuItem>
                      ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {model.reader !== true && titles.has(of) && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title={labels.again}
                  aria-label={`${labels.again}: ${title}`}
                  disabled={busy}
                  onClick={() => void start(RemakeReport, { report: uri })}
                >
                  <Icon name="refresh-cw" plain />
                </Button>
              )}
              {model.reader !== true && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title={labels.delete}
                  aria-label={`${labels.delete}: ${title}`}
                  disabled={busy}
                  onClick={() => void start(RemoveReport, { report: uri })}
                >
                  <Icon name="trash-2" plain />
                </Button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </ScrollArea>
  );
}

/** Registers the component; the view's tab (its title and icon) comes with its view type. */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(REPORTS_PANEL, ReportsPanel);
}

/** Keeps how to run a command, for what the panel asks as its member. */
export function start(context: ClientContext): void {
  run = context.run;
}
