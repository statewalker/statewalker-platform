// "Query with SQL": the file's tables, the editor, and the rows of the last answer. The file is read
// as its member through the page's content route; the queries run in the page's own worker.

import { Compartment, Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { useInstanceState, useModel, useViewState } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button, cn, Icon, Input } from "@statewalker/core.ui.view-shadcn";
import {
  type CodeEditor,
  createCodeEditor,
  languageOf,
} from "@statewalker/system.files/code-editor";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { MAX_ROWS, PAGE_BYTES, type SqlAnswer, type TableInfo } from "../src/api.js";
import { nameIn } from "../src/engine/kinds.js";
import { TEXTS, type TextKey } from "../src/texts.js";
import { completes } from "./completion.js";
import { EngineProblem, type Opened, PageEngine } from "./engine.js";
import { readFile } from "./page.js";
import { Rows } from "./rows.js";

interface Model {
  uri?: string;
  size?: number;
  rev?: string;
  labels?: Partial<Record<TextKey, string>>;
}
type Say = (key: TextKey, params?: Record<string, string | number>) => string;

const quoted = (name: string) =>
  /^[a-z_][a-z0-9_]*$/i.test(name) ? name : `"${name.replaceAll('"', '""')}"`;
const firstRows = (name: string) => `select * from ${quoted(name)} limit 100`;

function Tables(p: {
  tables: readonly TableInfo[];
  say: Say;
  onOpen(name: string): void;
  onRange(sheet: string, range: string): void;
}) {
  const { tables, say } = p;
  const [shown, setShown] = useState<string>();
  // one table is open at a time, so one field of cells
  const id = useId();
  const open = shown ?? tables[0]?.name;
  return (
    <ul aria-label={say("tables.title")} className="text-xs">
      {tables.map((t) => (
        <li key={t.name} className="border-b">
          <div className="flex items-center gap-1 pe-1">
            <button
              type="button"
              aria-expanded={t.name === open}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-2 py-1 text-start hover:bg-accent"
              onClick={() => setShown(t.name === open ? "" : t.name)}
            >
              <Icon name={t.name === open ? "chevron-down" : "chevron-right"} plain />
              <span className="min-w-0 flex-1 truncate font-mono" title={t.name}>
                {t.name}
              </span>
              {t.problem ? null : (
                <span
                  className="shrink-0 tabular-nums text-muted-foreground"
                  title={say("answer.count", { count: t.rows.toLocaleString() })}
                >
                  {t.rows.toLocaleString()}
                </span>
              )}
            </button>
            {t.problem ? null : (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`${say("query.run")}: ${firstRows(t.name)}`}
                title={firstRows(t.name)}
                onClick={() => p.onOpen(t.name)}
              >
                <Icon name="play" plain />
              </Button>
            )}
          </div>
          {t.name === open ? (
            <div className="px-2 pb-2">
              {t.problem ? (
                <p className="text-muted-foreground">
                  {t.problem === "empty" ? say("tables.empty") : t.problem}
                </p>
              ) : null}
              {t.asText ? (
                <p className="text-muted-foreground">
                  {say("tables.astext", { columns: t.asText.join(", ") })}
                </p>
              ) : null}
              {t.unsaved ? (
                <p className="text-muted-foreground">
                  {say("tables.unsaved", { count: t.unsaved.toLocaleString() })}
                </p>
              ) : null}
              <ul>
                {t.columns.map((c) => (
                  <li key={c.name} className="flex gap-2 py-0.5 ps-5">
                    <span className="min-w-0 flex-1 truncate font-mono" title={c.name}>
                      {c.name}
                    </span>
                    <span className="shrink-0 text-muted-foreground">{c.type.toLowerCase()}</span>
                  </li>
                ))}
              </ul>
              {t.sheet === undefined ? null : (
                <form
                  key={t.range}
                  className="flex items-center gap-1 pt-1 ps-5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const range = String(new FormData(e.currentTarget).get("range")).trim();
                    if (t.sheet !== undefined) p.onRange(t.sheet, range);
                  }}
                >
                  <label
                    htmlFor={id}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-muted-foreground"
                  >
                    {say("tables.range")}
                    <Input
                      id={id}
                      name="range"
                      defaultValue={t.range ?? ""}
                      title={say("tables.range.hint")}
                      placeholder="A3:F120"
                      pattern="[A-Za-z]{1,3}[0-9]+:[A-Za-z]{1,3}[0-9]+"
                      className="h-6 min-w-0 px-1.5 font-mono text-xs"
                    />
                  </label>
                  <Button
                    type="submit"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={say("tables.range.use")}
                    title={say("tables.range.use")}
                  >
                    <Icon name="check" plain />
                  </Button>
                </form>
              )}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export default function SqlPanel({ client, surfaceId }: ComponentProps) {
  const { uri = "", rev, size = 0, labels } = useModel(client, surfaceId) as Model;
  const say: Say = (key, params = {}) =>
    (labels?.[key] ?? TEXTS[key]).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
  const sayRef = useRef(say);
  sayRef.current = say;
  const [sql, setSql] = useViewState(surfaceId, "sql", "");
  const [ranges, setRanges] = useViewState<Record<string, string>>(surfaceId, "ranges", {});
  const kept = JSON.stringify(ranges);
  const [opened, setOpened] = useState<Opened>();
  const [failed, setFailed] = useState("");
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
  const turns = useRef(0);

  const run = useCallback(async (asked?: string) => {
    const now = (asked ?? text.current).trim().replace(/;$/, "");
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
      const { code, message } = e as EngineProblem;
      setAnswer(undefined);
      setProblem(
        code === "stopped"
          ? sayRef.current("query.stopped")
          : code === "memory"
            ? sayRef.current("query.memory")
            : message,
      );
    } finally {
      if (engine.current === at && turn === turns.current) setRunning(false);
    }
  }, []);
  const runRef = useRef(run);
  runRef.current = run;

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
          Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => !!runRef.current() }])),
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

  // the tables, read again when the file changes or a range is corrected
  useEffect(() => {
    if (!uri) return;
    const its = new PageEngine();
    engine.current = its;
    let live = true;
    setFailed("");
    setRunning(false);
    setReading(true);
    (async () => {
      if (size > PAGE_BYTES)
        throw new Error(sayRef.current("view.large", { megabytes: PAGE_BYTES / 1e6 }));
      const bytes = await readFile(uri).catch(() => undefined);
      if (!bytes) throw new Error(sayRef.current("view.unread"));
      if (!live) return;
      const got = await its.open({ name: nameIn(uri), bytes, ranges: JSON.parse(kept) });
      if (!live) return;
      setOpened(got);
      setReading(false);
      const first = got.tables.find((t) => !t.problem);
      if (!text.current.trim() && first) write(firstRows(first.name));
      await runRef.current();
    })().catch((e: Error) => {
      if (!live) return;
      setReading(false);
      setOpened(undefined);
      setFailed(
        e instanceof EngineProblem && e.code === "engine"
          ? sayRef.current("view.noengine", { reason: e.message })
          : e.message,
      );
    });
    return () => {
      live = false;
      its.close();
    };
  }, [uri, rev, kept, tries, write]);

  useEffect(() => {
    editor.current?.view.dispatch({
      effects: completing.reconfigure(opened ? completes(opened.tables, opened.functions) : []),
    });
  }, [opened, completing]);

  const count = answer?.rows.length ?? 0;
  return (
    <div className="sw-fill sw-flush @container flex min-w-0 flex-col overflow-hidden bg-background">
      {failed ? (
        <Alert variant="destructive" className="rounded-none border-x-0 border-t-0">
          <AlertDescription className="flex items-center gap-2">
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{failed}</span>
            <Button size="xs" variant="outline" onClick={() => setTries(tries + 1)}>
              {say("view.again")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col @2xl:flex-row">
        <div className="max-h-36 shrink-0 overflow-auto border-b @2xl:max-h-none @2xl:w-64 @2xl:border-e @2xl:border-b-0">
          {opened ? (
            <Tables
              tables={opened.tables}
              say={say}
              onOpen={(name) => {
                write(firstRows(name));
                void run();
              }}
              onRange={(sheet, range) => {
                const { [sheet]: _, ...others } = ranges;
                setRanges(range ? { ...others, [sheet]: range } : others);
              }}
            />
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
            <span role="status" className="min-w-0 truncate text-muted-foreground">
              {reading
                ? say("view.reading")
                : running
                  ? say("query.running")
                  : answer
                    ? `${say(answer.more ? "answer.more" : "answer.count", { count: count.toLocaleString() })} · ${say("answer.took", { time: answer.took.toLocaleString() })}`
                    : null}
            </span>
          </div>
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
              <Rows answer={answer} label={say("answer.title")} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
