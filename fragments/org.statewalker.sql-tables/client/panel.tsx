// "Query with SQL": the tables of a file, or of several, the editor, and the rows of the last answer.
// The files are read as its member through the page's content route; the queries run in the page's
// own worker. A query kept in a file is written back when it is saved.

import { Compartment, Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { childUri } from "@statewalker/core.sdk";
import {
  openPicker,
  unsavedEdits,
  useAllowed,
  useInstanceState,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  fileIconName,
  Icon,
  NativeSelect,
} from "@statewalker/core.ui.view-shadcn";
import { FindFiles } from "@statewalker/system.files/api";
import {
  type CodeEditor,
  createCodeEditor,
  languageOf,
} from "@statewalker/system.files/code-editor";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChangeDatabase,
  MAX_ROWS,
  MakeDatabase,
  OpenSql,
  PAGE_BYTES,
  type SqlAnswer,
} from "../src/api.js";
import { kindOf, nameIn } from "../src/engine/kinds.js";
import type { Source } from "../src/sources.js";
import { TEXTS, type TextKey } from "../src/texts.js";
import { AnswerChart, KINDS } from "./chart.js";
import { completes } from "./completion.js";
import { EngineProblem, type GivenFile, type Opened, PageEngine } from "./engine.js";
import { readFile, run as runCommand, statFile, writeFile } from "./page.js";
import { Rows } from "./rows.js";
import { SaveAs, type Saved } from "./save.js";
import type { Say } from "./say.js";
import { firstRows, Tables } from "./tables.js";

interface Model {
  uri?: string;
  sources?: Source[];
  database?: string;
  query?: string;
  rev?: number;
  problem?: string;
  labels?: Partial<Record<TextKey, string>>;
}

/** The data files of the projects, to choose one. */
/** What was asked where another file was added, by the database made so: its own view goes on with
 * it. */
const carried = new Map<string, string>();

const chooseFile = (say: Say, taken: ReadonlySet<string>, choose: (uri: string) => void) =>
  openPicker({
    // the page has no text of this name, and shows the one given
    title: ["sql.add", say("tables.add")],
    placeholder: ["sql.find", say("tables.find")],
    items: async () => {
      const { projects } = await runCommand(FindFiles, {});
      return projects.flatMap(({ uri: root, name, paths }) =>
        paths
          .filter((path) => {
            const kind = kindOf(path);
            return kind && kind !== "xls";
          })
          .sort((a, b) => a.localeCompare(b))
          .map((path) => ({ path, uri: childUri(root, path) }))
          .filter(({ uri }) => !taken.has(uri))
          .map(({ path, uri }) => ({
            id: uri,
            label: nameIn(uri),
            detail: [...(projects.length > 1 ? [name] : []), ...path.split("/").slice(0, -1)].join(
              "/",
            ),
            icon: fileIconName(path),
            choose: () => choose(uri),
          })),
      );
    },
  });

export default function SqlPanel(props: ComponentProps) {
  const { client, surfaceId } = props;
  const model = useModel(client, surfaceId) as Model;
  const { uri = "", sources, database, query, rev, problem: wrong, labels } = model;
  const say: Say = (key, params = {}) =>
    (labels?.[key] ?? TEXTS[key]).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
  const sayRef = useRef(say);
  sayRef.current = say;
  const [sql, setSql] = useViewState(surfaceId, "sql", "");
  /** The text of the query's file as it was read or saved last, its lines ended as the editor's. */
  const [base, setBase] = useViewState(surfaceId, "base", "");
  const [theirs, setTheirs] = useState<string>();
  const [ranges, setRanges] = useViewState<Record<string, string>>(surfaceId, "ranges", {});
  const [shown, setShown] = useViewState(surfaceId, "shown", "table");
  const [kind, setKind] = useViewState(surfaceId, "kind", "auto");
  const [saving, setSaving] = useState(false);
  const [opened, setOpened] = useState<Opened>();
  const [failed, setFailed] = useState("");
  const [refused, setRefused] = useState("");
  /** The view's database was made by this page just now: its file is told. */
  const [made, setMade] = useState(false);
  const [tries, setTries] = useState(0);
  const [running, setRunning] = useState(false);
  const [reading, setReading] = useState(true);
  const [answer, setAnswer] = useState<SqlAnswer>();
  const [problem, setProblem] = useState("");
  const engine = useRef<PageEngine | undefined>(undefined);
  const editor = useRef<CodeEditor | undefined>(undefined);
  const parent = useRef<HTMLDivElement>(null);
  const [completing] = useState(() => new Compartment());
  const state = useInstanceState(surfaceId);
  const text = useRef(sql);
  const baseRef = useRef(base);
  baseRef.current = base;
  const turns = useRef(0);
  const mayChange =
    useAllowed(client, [{ access: ChangeDatabase.access ?? ("write" as const) }]).length > 0;

  const run = useCallback(async (asked?: string) => {
    const now = (asked ?? text.current).trim().replace(/[\s;]+$/, "");
    if (!engine.current || !now) return;
    // the answer of a query asked before is not shown any more
    const turn = ++turns.current;
    setRunning(true);
    setProblem("");
    const at = engine.current;
    try {
      const got = await at.query(now, MAX_ROWS);
      if (engine.current === at && turn === turns.current) setAnswer(got);
    } catch (e) {
      if (engine.current !== at || turn !== turns.current) return;
      setAnswer(undefined);
      setProblem(told(e as EngineProblem, sayRef.current));
    } finally {
      if (engine.current === at && turn === turns.current) setRunning(false);
    }
  }, []);
  const runRef = useRef(run);
  runRef.current = run;

  /** Whether the query's file ends its lines as Windows does. */
  const windows = useRef(false);
  /** The text of the query's file now. */
  const held = useCallback(async (from: string) => {
    const bytes = await readFile(from).catch(() => undefined);
    if (!bytes) return undefined;
    const now = new TextDecoder().decode(bytes);
    windows.current = now.includes("\r\n");
    return now.replace(/\r\n?/g, "\n");
  }, []);
  /** Writes the query into its file; when the file was changed elsewhere, only `over` that once the
   * person said so. Whether the file holds it now. */
  const keep = async (over = false) => {
    if (!query) return false;
    const now = text.current;
    try {
      const there = await held(query);
      if (!over && there !== undefined && there !== baseRef.current && there !== now) {
        setTheirs(there);
        return false;
      }
      const lines = windows.current ? now.replace(/\n/g, "\r\n") : now;
      await writeFile(query, new TextEncoder().encode(lines));
    } catch (e) {
      setRefused(say("save.failed", { reason: (e as Error).message }));
      return false;
    }
    setBase(now);
    setTheirs(undefined);
    setRefused("");
    return text.current === now;
  };
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const unsaved = !!query && sql !== base;
  useEffect(() => {
    return unsaved ? unsavedEdits.hold(query, () => keepRef.current()) : undefined;
  }, [unsaved, query]);

  // the editor; its text is the view's, kept while the view is
  const written = useCallback(
    (now: string) => {
      text.current = now;
      setSql(now);
    },
    [setSql],
  );
  const title = say("query.title");
  useEffect(() => {
    if (!parent.current) return;
    const created = createCodeEditor(
      parent.current,
      text.current,
      languageOf("query.sql"),
      { onChange: written },
      {
        state,
        label: title,
        extensions: [
          completing.of([]),
          Prec.highest(
            keymap.of([
              { key: "Mod-Enter", run: () => !!runRef.current() },
              { key: "Mod-s", preventDefault: true, run: () => !!keepRef.current() },
            ]),
          ),
        ],
      },
    );
    editor.current = created;
    return () => {
      created.dispose();
      editor.current = undefined;
    };
  }, [state, title, written, completing]);
  /** Another query in the place of the one written, which Undo brings back. */
  const write = useCallback(
    (now: string) => {
      const view = editor.current?.view;
      if (view) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: now } });
      else written(now);
    },
    [written],
  );

  // the query's file: its text, unless what is written here is not saved yet
  const takeText = useCallback(
    async (from: string) => {
      const now = await held(from);
      if (now === undefined) throw new Error(sayRef.current("view.unread"));
      if (now === baseRef.current) return;
      if (text.current !== baseRef.current && text.current !== now) return setTheirs(now);
      setBase(now);
      setTheirs(undefined);
      if (text.current !== now) write(now);
    },
    [setBase, write, held],
  );

  // the tables, read again when a file changes, one comes or goes, or a range is corrected
  const loading = useRef(0);
  const read = useRef({ of: "", files: new Map<string, Uint8Array>() });
  const wanted = JSON.stringify([sources, database ? {} : ranges]);
  // `rev` says that a file changed
  useEffect(() => {
    if (!uri) return;
    const turn = ++loading.current;
    const live = () => turn === loading.current;
    (async () => {
      if (wrong) throw new Error(wrong);
      const [its, cells] = JSON.parse(wanted) as [Source[], Record<string, string>];
      if (query) await takeText(query);
      const stats = await Promise.all(its.map((s) => statFile(s.uri)));
      if (!live()) return;
      if (!its.length) throw new Error(sayRef.current("view.nofiles"));
      if (stats.reduce((sum, s) => sum + (s?.size ?? 0), 0) > PAGE_BYTES)
        throw new Error(sayRef.current("view.large", { megabytes: PAGE_BYTES / 1e6 }));
      const of = JSON.stringify([its, cells, stats.map((s) => s?.stamp), tries]);
      // the tables that are open are these; one that was to replace them is not needed any more
      if (engine.current && read.current.of === of) return setReading(false);
      setReading(true);
      const keys = its.map((s, i) => `${stats[i]?.stamp} ${s.uri}`);
      const files = await Promise.all(
        its.map(async ({ uri: at, name, tables }, i): Promise<GivenFile> => {
          const key = keys[i] as string;
          const bytes =
            stats[i] &&
            (read.current.files.get(key) ?? (await readFile(at).catch(() => undefined)));
          if (!bytes && !tables && its.length === 1) throw new Error(sayRef.current("view.unread"));
          return {
            id: at,
            name,
            ranges: cells,
            ...(tables && { tables }),
            ...(bytes && { bytes }),
          };
        }),
      );
      if (!live()) return;
      engine.current?.close();
      const next = new PageEngine();
      engine.current = next;
      // none are open until they are read, whatever happens meanwhile
      read.current.of = "";
      setRunning(false);
      const got = await next.open(files);
      if (!live()) return next.close();
      read.current = {
        of,
        files: new Map(
          files.flatMap(({ bytes }, i) => (bytes ? [[keys[i] as string, bytes]] : [])),
        ),
      };
      setFailed("");
      setOpened(got);
      setReading(false);
      const first = got.tables.find((t) => !t.problem);
      const asked = carried.get(uri);
      if (asked !== undefined) {
        carried.delete(uri);
        setMade(true);
      }
      if (!text.current.trim() && !query && (asked || first))
        write(asked || firstRows((first as { name: string }).name));
      await runRef.current();
    })().catch((e: Error) => {
      if (!live()) return;
      engine.current?.close();
      engine.current = undefined;
      setReading(false);
      setOpened(undefined);
      setAnswer(undefined);
      setFailed(
        e instanceof EngineProblem && e.code === "engine"
          ? sayRef.current("view.noengine", { reason: e.message })
          : e.message,
      );
    });
  }, [uri, rev, wanted, wrong, query, tries, write, takeText]);
  useEffect(
    () => () => {
      loading.current++;
      engine.current?.close();
      engine.current = undefined;
    },
    [],
  );

  useEffect(() => {
    editor.current?.view.dispatch({
      effects: completing.reconfigure(opened ? completes(opened.tables, opened.functions) : []),
    });
  }, [opened, completing]);

  /** Runs what changes the database; its file then says so to every view of it. */
  const change = async (act: () => Promise<unknown>) => {
    setRefused("");
    await act().catch((e: Error) => setRefused(say("tables.failed", { reason: e.message })));
  };
  const changing = mayChange && database ? database : undefined;
  const add = (file: string) =>
    change(() =>
      changing
        ? runCommand(ChangeDatabase, { database: changing, add: [file] })
        : runCommand(MakeDatabase, { files: [uri, file] }).then((its) => {
            carried.set(its.uri, text.current);
            return runCommand(OpenSql, { file: its.uri });
          }),
    );
  const asBytes = async (as: Saved): Promise<Uint8Array> => {
    if (as === "sql") return new TextEncoder().encode(text.current);
    if (!engine.current) throw new Error(say("view.unread"));
    try {
      return await engine.current.save(text.current.trim().replace(/[\s;]+$/, ""), as);
    } catch (e) {
      throw new Error(told(e as EngineProblem, say));
    }
  };

  const count = answer?.rows.length ?? 0;
  const alert = failed || refused;
  return (
    <div className="sw-fill sw-flush @container flex min-w-0 flex-col overflow-hidden bg-background">
      {alert ? (
        <Alert variant="destructive" className="rounded-none border-x-0 border-t-0">
          <AlertDescription className="flex items-center gap-2">
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{alert}</span>
            {failed ? (
              <Button size="xs" variant="outline" onClick={() => setTries(tries + 1)}>
                {say("view.again")}
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      {made ? (
        <Alert className="rounded-none border-x-0 border-t-0">
          <AlertDescription className="flex items-center gap-2">
            <span className="min-w-0 flex-1" role="status">
              {say("tables.made", { name: nameIn(uri) })}
            </span>
            <Button size="xs" variant="outline" onClick={() => setMade(false)}>
              {say("tables.made.close")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {theirs === undefined ? null : (
        <Alert className="rounded-none border-x-0 border-t-0">
          <AlertDescription className="flex items-center gap-2">
            <span className="min-w-0 flex-1">{say("query.changed")}</span>
            <Button size="xs" variant="outline" onClick={() => void keep(true)}>
              {say("query.mine")}
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setBase(theirs);
                write(theirs);
                setTheirs(undefined);
                void run();
              }}
            >
              {say("query.theirs")}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex min-h-0 flex-1 flex-col @2xl:flex-row">
        <div className="max-h-36 shrink-0 overflow-auto border-b @2xl:max-h-none @2xl:w-64 @2xl:border-e @2xl:border-b-0">
          {opened ? (
            <Tables
              tables={opened.tables}
              say={say}
              files={(sources?.length ?? 0) > 1 || !!database}
              onOpen={(name) => {
                if (query) return void run(firstRows(name));
                write(firstRows(name));
                void run();
              }}
              onRange={
                database && !changing
                  ? undefined
                  : (table, range) => {
                      if (changing)
                        return void change(() =>
                          runCommand(ChangeDatabase, {
                            database: changing,
                            cells: { [table.name]: range },
                          }),
                        );
                      const { [table.sheet as string]: _, ...others } = ranges;
                      setRanges(range ? { ...others, [table.sheet as string]: range } : others);
                    }
              }
              onRename={
                changing === undefined
                  ? undefined
                  : (name, to) =>
                      void change(() =>
                        runCommand(ChangeDatabase, { database: changing, rename: { [name]: to } }),
                      )
              }
              onRemove={
                changing === undefined
                  ? undefined
                  : (name) =>
                      void change(() =>
                        runCommand(ChangeDatabase, { database: changing, remove: [name] }),
                      )
              }
            />
          ) : null}
          {mayChange && !wrong && (changing || !query) ? (
            <Button
              size="xs"
              variant="ghost"
              className="m-1"
              onClick={() =>
                chooseFile(
                  say,
                  new Set(
                    // an Excel file may have tabs that are no tables yet
                    (sources ?? []).filter((s) => kindOf(s.name) !== "xlsx").map((s) => s.uri),
                  ),
                  (file) => void add(file),
                )
              }
            >
              <Icon name="plus" plain />
              {say("tables.add")}
            </Button>
          ) : null}
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div ref={parent} className="h-2/5 max-h-72 min-h-24 shrink-0 overflow-hidden" />
          <div className="flex items-center gap-2 border-y px-2 py-1 text-xs">
            {running ? (
              <Button size="xs" variant="outline" onClick={() => void engine.current?.stop()}>
                <Icon name="square" plain />
                {say("query.stop")}
              </Button>
            ) : (
              <Button
                size="xs"
                disabled={reading || !opened || !sql.trim()}
                title={`${say("query.run")} (Ctrl+Enter)`}
                onClick={() => void run()}
              >
                <Icon name="play" plain />
                {say("query.run")}
              </Button>
            )}
            {query && mayChange ? (
              <Button
                size="xs"
                variant="outline"
                disabled={!unsaved}
                title={`${say("query.save")} (Ctrl+S)`}
                onClick={() => void keep()}
              >
                {say("query.save")}
              </Button>
            ) : null}
            <span role="status" className="min-w-0 flex-1 truncate text-muted-foreground">
              {reading
                ? say("view.reading")
                : running
                  ? say("query.running")
                  : answer
                    ? `${say(answer.more ? "answer.more" : "answer.count", { count: count.toLocaleString() })} · ${say("answer.took", { time: answer.took.toLocaleString() })}`
                    : null}
            </span>
            {answer && count ? (
              <>
                {shown === "chart" ? (
                  <NativeSelect
                    size="sm"
                    className="h-6 py-0 text-xs"
                    aria-label={say("answer.kind")}
                    value={kind}
                    onChange={(e) => setKind(e.currentTarget.value)}
                  >
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {say(`answer.kind.${k}`)}
                      </option>
                    ))}
                  </NativeSelect>
                ) : null}
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={say(shown === "chart" ? "answer.table" : "answer.chart")}
                  title={say(shown === "chart" ? "answer.table" : "answer.chart")}
                  onClick={() => setShown(shown === "chart" ? "table" : "chart")}
                >
                  <Icon name={shown === "chart" ? "table" : "chart-column"} plain />
                </Button>
              </>
            ) : null}
            {mayChange && opened ? (
              <Button
                size="xs"
                variant="ghost"
                aria-expanded={saving}
                disabled={!sql.trim()}
                onClick={() => setSaving(!saving)}
              >
                <Icon name="download" plain />
                {say("save.open")}
              </Button>
            ) : null}
          </div>
          {saving ? (
            <SaveAs
              uri={uri}
              name={`${nameIn(uri).replace(/(\.database)?\.\w+$/, "")} ${say("save.answer")}`}
              say={say}
              bytes={asBytes}
              onClose={() => setSaving(false)}
            />
          ) : null}
          {problem ? (
            <Alert variant="destructive" className="rounded-none border-0">
              <AlertDescription className="overflow-auto whitespace-pre-wrap font-mono text-xs">
                {problem}
              </AlertDescription>
            </Alert>
          ) : answer && !count ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{say("answer.none")}</p>
          ) : answer ? (
            <div className={cn("flex min-h-0 flex-1", running && "opacity-60")}>
              {shown === "chart" ? (
                <AnswerChart {...props} answer={answer} kind={kind} />
              ) : (
                <Rows answer={answer} label={say("answer.title")} />
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** What a query is ended with, in the member's words where they are ours. */
const told = ({ code, message }: EngineProblem, say: Say) =>
  code === "stopped" ? say("query.stopped") : code === "memory" ? say("query.memory") : message;
