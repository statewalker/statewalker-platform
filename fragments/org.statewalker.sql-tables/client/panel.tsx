// "Query with SQL": the tables of a file, or of several, the editor, and the rows of the last answer.
// The files are read as its member through the page's content route; the queries run in the page's
// own worker. A query kept in a file is written back when it is saved.

import { Compartment, Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { childUri } from "@statewalker/core.sdk";
import {
  openFile,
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
import type { RunScript } from "@statewalker/fragment.scripts/api";
import { FindFiles } from "@statewalker/system.files/api";
import {
  type CodeEditor,
  createCodeEditor,
  languageOf,
} from "@statewalker/system.files/code-editor";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChangeDatabase, MAX_ROWS, MakeDatabase, OpenSql, type SqlAnswer } from "../src/api.js";
import { isTable, kindOf, madeName, nameIn, PAGE_BYTES } from "../src/engine/kinds.js";
import type { Source } from "../src/sources.js";
import { inText, type Statement, statementsOf } from "../src/statements.js";
import { TEXTS, type TextKey } from "../src/texts.js";
import { type Aim, aimOf, aims } from "./aim.js";
import { Answers, type Ran } from "./answers.js";
import { AnswerChart, KINDS } from "./chart.js";
import { completes } from "./completion.js";
import { EngineProblem, type Opened } from "./engine.js";
import { OpenFiles } from "./files.js";
import { readFile, run as runCommand, writeFile } from "./page.js";
import { Rows } from "./rows.js";
import { SaveAs, type Saved } from "./save.js";
import type { Say } from "./say.js";
import { EVIDENCE, evidenceQuery, fileColumn, fileOf, placeOf, wordsIn } from "./source.js";
import { firstRows, Tables } from "./tables.js";

/** Its token alone: its module has all that scripts are declared with. */
const RUN_SCRIPT = { id: "org.statewalker.scripts/run" } as typeof RunScript;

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
          .filter((path) => isTable(path) || madeName(path))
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
  /** The scripts that make their data now, by their URIs. */
  const [making, setMaking] = useState<ReadonlySet<string>>(new Set());
  const [tries, setTries] = useState(0);
  const [running, setRunning] = useState(false);
  const [reading, setReading] = useState(true);
  /** The queries run last, each with what came of it, and which of them is shown. */
  const [ran, setRan] = useState<readonly Ran[]>([]);
  const [at, setAt] = useState(0);
  /** How many run together, and the one that runs now. */
  const [going, setGoing] = useState({ at: 1, count: 1 });
  const [aim, setAim] = useState<{ of: Aim["of"]; count: number }>();
  const panel = useId();
  const [files] = useState(() => new OpenFiles());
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

  /** What was run last, and of which text. */
  const last = useRef<{ statements: readonly Statement[]; of: string }>(undefined);
  /** The turn whose queries are not to go on. */
  const ended = useRef(0);

  /** Runs the statements one after the other, by themselves what Run is to run. One that fails does
   * not keep the next from being run, as each only reads. */
  const run = useCallback(
    async (asked?: readonly Statement[]) => {
      const view = editor.current?.view;
      const statements = asked ?? (view ? aimOf(view.state, view.hasFocus).statements : []);
      const engine = files.engine;
      if (!engine || !statements.length) return;
      last.current = { statements, of: text.current };
      // the answer of a query asked before is not shown any more
      const turn = ++turns.current;
      const live = () => files.engine === engine && turn === turns.current;
      const got: Ran[] = [];
      setRunning(true);
      for (const { sql, line } of statements) {
        setGoing({ at: got.length + 1, count: statements.length });
        let one: Ran;
        let stopped = ended.current === turn;
        try {
          if (stopped) throw new EngineProblem("stopped", "");
          one = { sql, answer: await engine.query(sql, MAX_ROWS) };
        } catch (e) {
          stopped ||= (e as EngineProblem).code === "stopped";
          one = { sql, problem: inText(told(e as EngineProblem, sayRef.current), line) };
        }
        if (!live()) return;
        got.push(one);
        setRan([...got]);
        if (got.length === 1) setAt(0);
        if (stopped) break;
      }
      setRunning(false);
    },
    [files],
  );
  /** Runs again what was run last, or the query at the cursor once the text is another one. */
  const again = useCallback(() => {
    const before = last.current;
    const view = editor.current?.view;
    return run(
      before?.of === text.current ? before.statements : view && aimOf(view.state, true).statements,
    );
  }, [run]);
  /** Opens the file that a row names, at the words its value was read from where they are kept. */
  const hasWords = !!opened?.tables.some((t) => t.name === EVIDENCE && !t.problem);
  const showSource = async ({ columns }: SqlAnswer, row: readonly unknown[], i: number) => {
    const file = fileOf(columns, row);
    if (!file) return;
    let words = wordsIn(columns, row);
    if (!words && hasWords && i !== fileColumn(columns))
      words = await files.engine
        ?.query(evidenceQuery(columns, row, i, opened?.tables), 2)
        .then((a) => (a.rows.length === 1 ? wordsIn(a.columns, a.rows[0] ?? []) : undefined))
        // the query of the person runs, say: the file alone is opened
        .catch(() => undefined);
    await openFile(file, words ? { place: placeOf(words) } : {});
  };
  const runRef = useRef({ run, again });
  runRef.current = { run, again };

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
  /** What Run is to run now; a cursor moved within its query changes nothing. */
  const aimed = useCallback(
    ({ of, statements: { length: count } }: Aim) =>
      setAim((now) => (now?.of === of && now.count === count ? now : { of, count })),
    [],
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
          aims(aimed),
          Prec.highest(
            keymap.of([
              { key: "Mod-Enter", run: () => !!runRef.current.run() },
              { key: "Mod-s", preventDefault: true, run: () => !!keepRef.current() },
            ]),
          ),
        ],
      },
    );
    editor.current = created;
    aimed(aimOf(created.view.state, created.view.hasFocus));
    return () => {
      created.dispose();
      editor.current = undefined;
    };
  }, [state, title, written, completing, aimed]);
  /** Another query in the place of the one written, which Undo brings back. */
  const write = useCallback(
    (now: string) => {
      const view = editor.current?.view;
      if (view)
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: now },
          // what was selected is no part of this one
          selection: { anchor: 0 },
        });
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
      if (!live()) return;
      const got = await files.read(its, {
        cells,
        tries,
        reads: () => setReading(true),
        replaced: () => setRunning(false),
      });
      if (!got || !live()) return;
      // the tables that are open are these
      if (got === "same") return setReading(false);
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
      await runRef.current.again();
    })().catch((e: Error) => {
      if (!live()) return;
      files.close();
      setReading(false);
      setOpened(undefined);
      setRan([]);
      setFailed(e instanceof EngineProblem ? unopened(e, sayRef.current) : e.message);
    });
  }, [uri, rev, wanted, wrong, query, tries, files, write, takeText]);
  useEffect(
    () => () => {
      loading.current++;
      files.close();
    },
    [files],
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
  /** Has the script at `at` make its data again; the view then hears that it is another one. */
  const make = async (at: string) => {
    const script = sources?.find((s) => s.uri === at)?.made;
    if (!script) return;
    setRefused("");
    setMaking((now) => new Set([...now, at]));
    try {
      const { state } = await runCommand(RUN_SCRIPT, script);
      // the data stays as it was, and says why
      if (state !== "ok") setTries((n) => n + 1);
    } catch (e) {
      setRefused(say("tables.made.none", { reason: (e as Error).message }));
    } finally {
      setMaking((now) => new Set([...now].filter((other) => other !== at)));
    }
  };
  const only = sources?.length === 1 && sources[0]?.made ? sources[0].uri : undefined;
  const asBytes = async (as: Saved): Promise<Uint8Array> => {
    if (as === "sql") return new TextEncoder().encode(text.current);
    if (!files.engine) throw new Error(say("view.unread"));
    try {
      // the rows that are shown; a query not run yet otherwise
      const sql = shownNow?.sql ?? statementsOf(text.current)[0]?.sql;
      return await files.engine.save(sql ?? "", as);
    } catch (e) {
      throw new Error(told(e as EngineProblem, say));
    }
  };

  const shownNow = ran[at];
  const { answer, problem } = shownNow ?? {};
  const count = answer?.rows.length ?? 0;
  /** What is shown is the run before. */
  const old = running && going.at === 1;
  const every = aim?.of === "all" && aim.count > 1;
  /** The editor keeps its cursor, which says what is run, while the pointer presses a button. */
  const keepCursor = (e: { preventDefault(): void }) => e.preventDefault();
  const alert = failed || refused;
  return (
    <div className="sw-fill sw-flush @container flex min-w-0 flex-col overflow-hidden bg-background">
      {alert ? (
        <Alert variant="destructive" className="rounded-none border-x-0 border-t-0">
          <AlertDescription className="flex items-center gap-2">
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{alert}</span>
            {failed ? (
              <Button
                size="xs"
                variant="outline"
                disabled={making.size > 0}
                onClick={() => (only && mayChange ? void make(only) : setTries(tries + 1))}
              >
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
              {say("tables.added", { name: nameIn(uri) })}
            </span>
            <Button size="xs" variant="outline" onClick={() => setMade(false)}>
              {say("tables.added.close")}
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
                void again();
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
                const first = statementsOf(firstRows(name));
                // what is written stays where it is a file's, or several queries
                if (!query && statementsOf(text.current).length < 2) write(firstRows(name));
                void run(first);
              }}
              making={making}
              onMake={mayChange ? (at) => void make(at) : undefined}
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
              <Button
                size="xs"
                variant="outline"
                onMouseDown={keepCursor}
                onClick={() => {
                  ended.current = turns.current;
                  void files.engine?.stop();
                }}
              >
                <Icon name="square" plain />
                {say("query.stop")}
              </Button>
            ) : (
              <Button
                size="xs"
                disabled={reading || !opened || !aim?.count}
                title={every ? say("query.run.all.hint") : `${say("query.run.hint")} (Ctrl+Enter)`}
                onMouseDown={keepCursor}
                onClick={() => void run()}
              >
                <Icon name="play" plain />
                {say(
                  every
                    ? "query.run.all"
                    : aim?.of === "selection"
                      ? "query.run.selection"
                      : "query.run",
                )}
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
                  ? going.count > 1
                    ? say("query.running.of", going)
                    : say("query.running")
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
              name={`${(madeName(nameIn(uri)) ?? nameIn(uri)).replace(/(\.database)?\.\w+$/, "")} ${say("save.answer")}`}
              say={say}
              bytes={asBytes}
              onClose={() => setSaving(false)}
            />
          ) : null}
          {ran.length > 1 ? (
            <Answers ran={ran} at={at} say={say} panel={panel} choose={setAt} />
          ) : null}
          <div
            id={panel}
            className="flex min-h-0 flex-1 flex-col"
            {...(ran.length > 1 && { role: "tabpanel", "aria-labelledby": `${panel}-${at}` })}
          >
            {problem ? (
              <Alert
                variant="destructive"
                className={cn("rounded-none border-0", old && "opacity-60")}
              >
                <AlertDescription className="overflow-auto whitespace-pre-wrap font-mono text-xs">
                  {problem}
                </AlertDescription>
              </Alert>
            ) : answer && !count ? (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">{say("answer.none")}</p>
            ) : answer ? (
              <div className={cn("flex min-h-0 flex-1", old && "opacity-60")}>
                {shown === "chart" ? (
                  <AnswerChart {...props} answer={answer} kind={kind} />
                ) : (
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <Rows
                      key={at}
                      answer={answer}
                      label={say("answer.title")}
                      onSource={(row, i) => void showSource(answer, row, i)}
                    />
                    {hasWords && fileColumn(answer.columns) >= 0 ? (
                      <p className="border-t px-2 py-1 text-xs text-muted-foreground">
                        {say("answer.source")}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/** What a query is ended with, in the member's words where they are ours. */
const told = ({ code, message }: EngineProblem, say: Say) =>
  code === "stopped" ? say("query.stopped") : code === "memory" ? say("query.memory") : message;
/** Why the files are not open. */
function unopened({ code, message }: EngineProblem, say: Say): string {
  if (code === "no-files") return say("view.nofiles");
  if (code === "too-large") return say("view.large", { megabytes: PAGE_BYTES / 1e6 });
  if (code === "not-made" || code === "not-built")
    return say("tables.made.none", { reason: message });
  if (code === "unread") return say("view.unread");
  return code === "engine" ? say("view.noengine", { reason: message }) : message;
}
