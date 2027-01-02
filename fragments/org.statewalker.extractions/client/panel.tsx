// The grid of a definition: its files as rows, its fields as columns. Over it, what filling the tables
// would cost and a trial; a column's menu changes the definition's file; a click on a value opens its
// document at the words it was copied from. The rows are read as the page's member.

import { fromBase64 } from "@statewalker/core.sdk";
import type { EditorTool } from "@statewalker/core.sdk/client";
import {
  openFile,
  runOn,
  useDocument,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChangeColumn,
  Export,
  type Field,
  Grid,
  type GridFile,
  Locate,
  Suggest,
  type Tables,
  Try,
} from "../src/api.js";
import { LABELS, type Label } from "../src/texts.js";
import { newColumns, type Tried, triedOf } from "./cells.js";
import { ColumnForm, Suggestions } from "./column-form.js";
import { run, save } from "./page.js";
import { Rows } from "./rows.js";

/** The view's text of `key`, in the member's language. */
export type Say = (key: Label, params?: Record<string, string | number>) => string;

interface Model {
  uri?: string;
  rev?: number;
  usable?: boolean;
  working?: boolean;
  attention?: boolean;
  name?: string;
  files?: string;
  find?: string;
  cost?: string;
  to?: string;
  auto?: string;
  used?: string;
  status?: string;
  /** Why no model answers, and the words of the button that changes it. */
  missing?: { why: string; choose: string } | null;
  may?: { allow?: boolean; change?: boolean };
  labels?: Partial<Record<Label, string>>;
}

/** What was read of a table. */
interface Read {
  tables: Tables;
  table: string;
  files: GridFile[];
  count: number;
  chosen: string[];
  write: boolean;
  unreachable: string[];
}

const nameIn = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export default function GridPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as Model;
  const { uri = "", rev, usable, labels } = model;
  const said = JSON.stringify(labels ?? {});
  const say = useMemo<Say>(() => {
    const own = JSON.parse(said) as Model["labels"];
    return (key, params = {}) =>
      (own?.[key] ?? LABELS[key]).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
  }, [said]);
  const [table, setTable] = useViewState(surfaceId, "table", "");
  const [read, setRead] = useState<Read>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  /** The rows could not be read: nothing reads them again by itself. */
  const [broken, setBroken] = useState(false);
  /** What was tried, and the tables it was asked of. */
  const [trial, setTrial] = useState<{ tried: Tried; of: string }>();
  /** How often a column was changed here. */
  const changes = useRef(0);
  const [trying, setTrying] = useState(false);
  /** The column in the form: a new one, or one there is. */
  const [form, setForm] = useState<{ field?: Field }>();
  const [suggesting, setSuggesting] = useState(false);
  const turn = useRef(0);

  /** Reads the rows anew, as many files as are shown, or the next ones. */
  const load = useCallback(
    async (wanted: string, have: readonly GridFile[], least: number) => {
      const own = ++turn.current;
      setLoading(true);
      setBroken(false);
      try {
        let files = [...have];
        for (;;) {
          const got = await run(Grid, {
            definition: uri,
            ...(wanted ? { table: wanted } : {}),
            from: files.length,
          });
          if (own !== turn.current) return;
          files = [...files, ...(got.files as GridFile[])];
          const done = !got.files.length || files.length >= Math.min(least, got.count);
          if (done) {
            setRead({ ...(got as Omit<Read, "files">), files });
            setError("");
            break;
          }
        }
      } catch (e) {
        if (own !== turn.current) return;
        // the table was renamed, or is gone: the first one is shown
        if (wanted && !have.length) return void load("", [], least);
        setError((e as Error).message);
        setBroken(true);
      }
      setLoading(false);
    },
    [uri],
  );
  const shown = useRef(0);
  shown.current = read?.files.length ?? 0;
  // `rev` says that there is something new
  useEffect(() => {
    if (uri && usable) void load(table, [], Math.max(1, shown.current));
    else if (usable === false) setRead(undefined);
  }, [uri, usable, rev, table, load]);

  const act = useCallback((work: () => Promise<unknown>) => {
    setError("");
    work().catch((e: Error) => setError(e.message));
  }, []);
  const name = read?.table ?? "";
  const change = useCallback(
    async (args: { column?: string; put?: Field; at?: number }) => {
      const { cancelled } = await run(ChangeColumn, { definition: uri, table: name, ...args });
      if (cancelled) return;
      // what was tried, or is being tried, was asked otherwise
      changes.current++;
      setTrial(undefined);
    },
    [uri, name],
  );
  /** The tables as they are, whoever changed them. */
  const now = JSON.stringify(read?.tables ?? {});
  const attempt = () => {
    setTrying(true);
    const [of, before] = [now, changes.current];
    setError("");
    run(Try, { definition: uri })
      .then(
        (tried) => {
          if (changes.current === before) setTrial({ tried: tried as Tried, of });
        },
        (e: Error) => setError(e.message),
      )
      .finally(() => setTrying(false));
  };
  const place = (file: GridFile, quote?: string) =>
    act(async () => {
      const { place } = quote ? await run(Locate, { uri: file.uri, quote }) : {};
      if (quote && !place) setError(say("grid.gone", { name: nameIn(file.path) }));
      await openFile(file.uri, { ownTab: true, ...(place ? { place } : {}) });
    });

  const names = JSON.stringify(Object.keys(read?.tables ?? {}));
  const write = !!read?.write;
  const has = !!read;
  const tools = useMemo<EditorTool[]>(() => {
    const all = JSON.parse(names) as string[];
    const keep = (as: "csv" | "xlsx") => () =>
      act(async () => {
        const { name: file, base64 } = await run(Export, { definition: uri, as, table: name });
        save(file, fromBase64(base64));
      });
    return [
      ...(all.length > 1
        ? [
            {
              id: "table",
              label: say("grid.table"),
              icon: "table",
              group: "table",
              menu: "view",
              value: {
                type: "choice" as const,
                is: name,
                choices: all.map((id) => ({ id, label: id })),
                set: setTable,
              },
            },
          ]
        : []),
      ...(write
        ? [
            {
              id: "add-column",
              label: say("column.add"),
              icon: "plus",
              group: "columns",
              menu: "edit",
              run: () => setForm({}),
            },
            {
              id: "suggest-columns",
              label: say("suggest.open"),
              icon: "list-checks",
              group: "columns",
              menu: "edit",
              run: () => setSuggesting(true),
            },
          ]
        : []),
      ...(has
        ? [
            {
              id: "export-excel",
              label: say("export.excel"),
              icon: "file-spreadsheet",
              group: "export",
              menu: "file",
              run: keep("xlsx"),
            },
            {
              id: "export-csv",
              label: say("export.csv"),
              icon: "download",
              group: "export",
              menu: "file",
              run: keep("csv"),
            },
          ]
        : []),
      {
        id: "show-tables",
        label: say("view.folder"),
        icon: "database",
        group: "open",
        menu: "view",
        run: () => runOn(client, surfaceId, "folder"),
      },
      {
        id: "edit-definition",
        label: say("view.edit"),
        icon: "code",
        group: "open",
        menu: "view",
        run: () => runOn(client, surfaceId, "edit"),
      },
    ];
  }, [names, name, write, has, say, uri, act, client, surfaceId, setTable]);
  useDocument(surfaceId, { tools });

  const of = read?.tables[name];
  const tried = trial?.of === now ? trial.tried : undefined;
  const files = tried ? triedOf(tried, name) : (read?.files ?? []);
  const { may, attention } = model;
  const more = [model.find, model.to, model.auto, model.used].filter(Boolean);
  return (
    <div className="sw-fill sw-flush flex min-w-0 flex-col overflow-hidden text-sm">
      <div className="flex flex-col gap-1 border-b px-3 py-2">
        {model.name ? <h2 className="font-medium">{model.name}</h2> : null}
        <p className="whitespace-pre-line text-muted-foreground">{model.files}</p>
        {usable ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p role="status" className="empty:hidden">
              {model.cost}
            </p>
            {write ? (
              <span className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  title={say("try.hint")}
                  disabled={trying || !read?.count}
                  onClick={attempt}
                >
                  {say(trying ? "try.going" : "try.do")}
                </Button>
                <Button
                  size="sm"
                  disabled={!!model.working || !read?.count}
                  onClick={() => runOn(client, surfaceId, "fill")}
                >
                  {say("view.fill")}
                </Button>
              </span>
            ) : null}
          </div>
        ) : null}
        {model.missing ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p>{model.missing.why}</p>
            {model.missing.choose ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => runOn(client, surfaceId, "choose")}
              >
                {model.missing.choose}
              </Button>
            ) : null}
          </div>
        ) : null}
        {more.length ? (
          <Collapsible defaultOpen={!!attention} key={String(attention)}>
            <CollapsibleTrigger className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <Icon name="chevron-right" plain className="size-3" />
              {say("grid.more")}
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col gap-1 pt-1 text-xs text-muted-foreground">
              {more.map((line) => (
                <p key={line}>{line}</p>
              ))}
              {write && (may?.allow || may?.change) ? (
                <span className="flex flex-wrap gap-2">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => runOn(client, surfaceId, "allow")}
                  >
                    {say(may.change ? "view.change-limit" : "view.allow")}
                  </Button>
                  {may.change ? (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => runOn(client, surfaceId, "forbid")}
                    >
                      {say("view.forbid")}
                    </Button>
                  ) : null}
                </span>
              ) : null}
            </CollapsibleContent>
          </Collapsible>
        ) : null}
      </div>
      {[error, model.status].filter(Boolean).map((text) => (
        <Alert key={text} variant="destructive">
          <AlertDescription>{text}</AlertDescription>
        </Alert>
      ))}
      {broken ? (
        <div className="border-b px-3 py-1.5">
          <Button
            size="xs"
            variant="outline"
            onClick={() => void load(table, [], Math.max(1, shown.current + 1))}
          >
            {say("grid.again")}
          </Button>
        </div>
      ) : null}
      {read?.unreachable.length ? (
        <Alert>
          <AlertDescription>
            {say("grid.unreachable", { projects: read.unreachable.join(", ") })}
          </AlertDescription>
        </Alert>
      ) : null}
      {tried ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-accent px-3 py-1.5">
          <p role="status">
            {say("try.shown", {
              count: tried.files.length,
              tokens: tried.tokens.toLocaleString(document.documentElement.lang || undefined),
            })}
          </p>
          <Button size="xs" variant="outline" onClick={() => setTrial(undefined)}>
            {say("try.close")}
          </Button>
        </div>
      ) : null}
      {of && read ? (
        files.length ? (
          <Rows
            key={name + String(!!tried)}
            fields={of.fields}
            files={files}
            each={of.each !== undefined}
            label={say("grid.rows", { table: name })}
            say={say}
            {...(tried || read.files.length >= read.count || loading || broken
              ? {}
              : { onEnd: () => void load(name, read.files, read.files.length + 1) })}
            onPlace={place}
            {...(write
              ? {
                  onEdit: (field: Field) => setForm({ field }),
                  onMove: (column: string, at: number) => act(() => change({ column, at })),
                  onRemove: (column: string) => act(() => change({ column })),
                }
              : {})}
          />
        ) : (
          <p className="p-3 text-muted-foreground">{say("grid.none")}</p>
        )
      ) : usable && !error ? (
        <p role="status" className={cn("p-3 text-muted-foreground")}>
          {say("grid.loading")}
        </p>
      ) : null}
      {form ? (
        <ColumnForm
          say={say}
          field={form.field}
          onClose={() => setForm(undefined)}
          onSave={(put) => change({ put, ...(form.field ? { column: form.field.name } : {}) })}
        />
      ) : null}
      {suggesting && read ? (
        <Suggestions
          say={say}
          onClose={() => setSuggesting(false)}
          ask={async (wish) => {
            const args = { files: read.chosen, ...(wish ? { wish } : {}) };
            const { definition } = await run(Suggest, args);
            return newColumns(definition.tables, read.tables, name);
          }}
          add={async (fields) => {
            // one after the other, in the order shown
            for (const put of fields) await change({ put });
          }}
        />
      ) : null}
    </div>
  );
}
