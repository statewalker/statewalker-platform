// A `.sql` file as a page. Its files are open in the page's own engine, and its queries run there, as
// its member may read them. What is chosen is the view's state; a choice runs the queries that use it
// again, the others keep their answers.

import type { CommandToken } from "@statewalker/core.sdk";
import { useModel, useViewState } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button, cn, Icon } from "@statewalker/core.ui.view-shadcn";
import { OpenSql } from "@statewalker/fragment.sql-tables/api";
import {
  EngineProblem,
  OpenFiles,
  PAGE_BYTES,
  type PageEngine,
  readFile,
  run as runCommand,
} from "@statewalker/fragment.sql-tables/page-engine";
import type { Source } from "@statewalker/fragment.sql-tables/sources";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Block, MAX_ROWS } from "../src/api.js";
import { type Ask, QueryFailed, remembered, runPage } from "../src/page.js";
import { type Say, sayer, type TextKey } from "../src/texts.js";
import { Blocks } from "./blocks.js";

/** org.statewalker.build's command (its `Build`): an application without it runs no scripts. */
const BuildProject = { kind: "command", id: "org.statewalker.build/build" } as CommandToken<
  { project: string },
  unknown
>;

interface Model {
  uri?: string;
  sources?: Source[];
  rev?: number;
  problem?: string;
  labels?: Partial<Record<TextKey, string>>;
  /** The page's project, and whether its member may write there. */
  project?: string;
  writes?: boolean;
}

export default function SqlPage(props: ComponentProps) {
  const { client, surfaceId } = props;
  const model = useModel(client, surfaceId) as Model;
  const { uri = "", sources, rev, problem: wrong, labels, project = "", writes = false } = model;
  const say = sayer(labels);
  const sayRef = useRef(say);
  sayRef.current = say;
  const [chosen, setChosen] = useViewState<Record<string, string>>(surfaceId, "chosen", {});
  const chosenRef = useRef(chosen);
  const [files] = useState(() => new OpenFiles());
  const [blocks, setBlocks] = useState<readonly Block[]>();
  /** Which turn of the page's queries is shown. */
  const [shown, setShown] = useState(0);
  /** Something changed, and what it was is not known yet. */
  const [checking, setChecking] = useState(false);
  /** What failed is that the project of a script was never built. */
  const [unbuilt, setUnbuilt] = useState(false);
  const shownRef = useRef(false);
  shownRef.current = !!blocks?.length;
  const [busy, setBusy] = useState<"reading" | "running" | "">("reading");
  const [failed, setFailed] = useState("");
  const [tries, setTries] = useState(0);
  /** The page as it is asked now: its text, and the engine with the answers it gave. */
  const page = useRef<
    | {
        text: string;
        engine: PageEngine;
        ask: Ask;
        at: { uri: string; project: string };
        tables: readonly string[];
      }
    | undefined
  >(undefined);
  const turns = useRef(0);
  const running = useRef(false);

  /** Runs the page's queries; what is there stays until all of them have answered, so that a form
   * keeps what is being written in it. */
  const run = useCallback(async () => {
    const at = page.current;
    if (!at) return;
    const turn = ++turns.current;
    const live = () => turn === turns.current;
    running.current = true;
    setBusy("running");
    setFailed("");
    setUnbuilt(false);
    try {
      const shown = await runPage(at.text, {
        say: sayRef.current,
        at: at.at,
        tables: at.tables,
        chosen: chosenRef.current,
        ask: (sql, values) => {
          // asked for a page that is not wanted any more, it would end the queries of the next one
          if (!live()) throw new EngineProblem("stopped", "");
          return at.ask(sql, values);
        },
        // a page that shows nothing yet shows what it has; a form once it is whole
        ...(!shownRef.current && {
          shows: (some) => live() && setBlocks(some.filter((b) => b.type !== "form")),
        }),
      });
      if (!live()) return;
      setBlocks(shown);
      setShown(turn);
    } catch (e) {
      if (live()) setFailed(why(e as Error, sayRef.current));
    } finally {
      if (live()) {
        running.current = false;
        setBusy("");
      }
    }
  }, []);

  // the page and its files, read again when one of them changes
  const wanted = JSON.stringify(sources ?? null);
  const reading = useRef(0);
  // `rev` says that a file changed
  useEffect(() => {
    if (!uri || wanted === "null") return;
    const turn = ++reading.current;
    const live = () => turn === reading.current;
    setChecking(true);
    (async () => {
      if (wrong) throw new Error(wrong);
      const bytes = await readFile(uri).catch(() => undefined);
      if (!live()) return;
      if (!bytes) throw new EngineProblem("unread", uri);
      const text = new TextDecoder().decode(bytes);
      const opened = await files.read(JSON.parse(wanted) as Source[], {
        tries,
        reads: () => setBusy("reading"),
        // what the last engine was asked is asked of the new one, once it has the files
        replaced: () => {
          turns.current++;
          running.current = false;
          page.current = undefined;
          setFailed("");
        },
      });
      const engine = files.engine;
      if (!live() || !opened || !engine) return;
      // an engine opened for a change that another overtook has not been asked yet
      const same = page.current?.engine === engine ? page.current : undefined;
      if (same?.text === text && same.at.project === project)
        return setBusy(running.current ? "running" : "");
      const ask: Ask = (sql, values) =>
        engine.query(sql, MAX_ROWS, values).catch((e: EngineProblem) => {
          // the engine's own end is the page's; what is wrong with a query is shown in its place
          if (e.code === "sql") throw new QueryFailed(e.message);
          throw e.code === "memory" ? new QueryFailed(sayRef.current("view.memory")) : e;
        });
      page.current = {
        text,
        engine,
        ask: same ? same.ask : remembered(ask),
        at: { uri, project },
        tables:
          opened === "same"
            ? (same?.tables ?? [])
            : opened.tables.filter((t) => !t.problem).map((t) => t.name),
      };
      await run();
    })()
      .catch((e: Error) => {
        if (!live()) return;
        turns.current++;
        running.current = false;
        files.close();
        page.current = undefined;
        setBlocks(undefined);
        setBusy("");
        setFailed(why(e, sayRef.current, project));
        setUnbuilt(e instanceof EngineProblem && e.code === "not-built");
      })
      .finally(() => live() && setChecking(false));
  }, [uri, rev, wanted, wrong, tries, files, run, project]);
  useEffect(
    () => () => {
      reading.current++;
      turns.current++;
      files.close();
    },
    [files],
  );

  const choose = (name: string, value: string) => {
    const next = { ...chosenRef.current, [name]: value };
    // another search is shown from its first page
    const pages = (blocks ?? []).flatMap((b) => (b.type === "pages" ? [b.name] : []));
    if (!pages.includes(name)) for (const its of pages) delete next[its];
    chosenRef.current = next;
    setChosen(chosenRef.current);
    void run();
  };

  /** Builds the project whose script makes the data, and reads the files again. */
  const build = async () => {
    setChecking(true);
    try {
      await runCommand(BuildProject, { project });
      setTries((now) => now + 1);
    } catch (e) {
      setFailed((e as Error).message);
      setChecking(false);
    }
  };

  return (
    <div className="sw-fill sw-flush @container flex min-w-0 flex-col overflow-hidden bg-background">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-2 text-xs">
        <span role="status" className="min-w-0 flex-1 truncate text-muted-foreground">
          {busy ? say(busy === "reading" ? "view.reading" : "view.running") : null}
        </span>
        {busy === "running" ? (
          <Button size="xs" variant="outline" onClick={() => void files.engine?.stop()}>
            <Icon name="square" plain />
            {say("view.stop")}
          </Button>
        ) : null}
        <Button
          size="xs"
          variant="ghost"
          onClick={() => void runCommand(OpenSql, { file: uri }).catch(() => {})}
        >
          <Icon name="database" plain />
          {say("view.edit")}
        </Button>
      </div>
      {failed ? (
        <Alert variant="destructive" className="rounded-none border-x-0 border-t-0">
          <AlertDescription className="flex items-center gap-2">
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{failed}</span>
            {unbuilt ? (
              <Button size="xs" variant="outline" disabled={checking} onClick={() => void build()}>
                {say("view.build")}
              </Button>
            ) : (
              <Button
                size="xs"
                variant="outline"
                onClick={() => (page.current ? void run() : setTries(tries + 1))}
              >
                {say("view.again")}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">
        <div
          className={cn(
            "mx-auto flex max-w-5xl flex-col gap-5 p-4 @3xl:p-8",
            busy === "running" && blocks?.length && "opacity-70",
          )}
          aria-busy={!!busy}
        >
          {blocks?.length ? (
            <Blocks
              {...props}
              uri={uri}
              blocks={blocks}
              say={say}
              choose={choose}
              writes={writes}
              busy={!!busy || checking}
              shown={shown}
              asked={() => turns.current}
            />
          ) : blocks && !busy && !failed ? (
            <p className="text-sm text-muted-foreground">{say("view.empty")}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The name of the file at an address. */
function fileOf(uri: string): string {
  const name = uri.slice(uri.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** Why the page is not shown, in the member's words where they are ours. */
function why(e: Error, say: Say, project = ""): string {
  if (!(e instanceof EngineProblem)) return e.message;
  switch (e.code) {
    case "no-files":
      return say("view.nofiles");
    case "too-large":
      return say("view.large", { megabytes: PAGE_BYTES / 1e6 });
    case "not-built":
      return say("view.unbuilt", { project: project.slice(project.lastIndexOf("/") + 1) });
    case "unread":
      return say("view.unread", { file: fileOf(e.message) });
    case "stopped":
      return say("view.stopped");
    case "memory": // the files themselves
      return say("view.memory");
    case "engine":
      return say("view.noengine", { reason: e.message });
    default:
      return e.message;
  }
}
