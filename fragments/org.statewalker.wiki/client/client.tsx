// The wiki fragment's client half (statewalker/statewalker-platform#313; sandclaw's wiki-viewer):
// WikiViewer, a component of webrun-views-react's tree that draws the viewer's whole data model
// with the shadcn kit. The ask form (a wiki or all), the answer with its citations as numbered
// chips and its sources (show the section, open the document), a cited section's text, and the
// saved answers and reports.

import {
  type ClientContext,
  type ClientRenderer,
  clock,
  type EditorTool,
  type OutlineEntry,
} from "@statewalker/core.sdk/client";
import {
  type Missing,
  MissingNote,
  openFile,
  runOn,
  useDocument,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icon,
  Input,
  ScrollArea,
  Section,
  SectionContent,
  SectionDescription,
  SectionHeader,
  SectionTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@statewalker/core.ui.view-shadcn";
import { createRenderer } from "@statewalker/fragment.markdown/render";
import { Unread, type UnreadFiles } from "@statewalker/fragment.search/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  createContext,
  type FormEvent,
  type MouseEvent,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  type Answer,
  type Citation,
  type Snapshot,
  type SnapshotInfo,
  WIKI_ANSWER,
  WIKI_VIEW_PREFIX,
  WIKI_VIEWER,
  type Wiki,
} from "../src/api.js";
import { WIKI_EXTENSIONS } from "../src/index-core.js";

type Labels = Record<string, string>;
type Run = (name: string, context?: object) => void;

/** Runs a command as the page's member; held from the page's start. */
let runCommand: ClientContext["run"] | undefined;

/** `{name}` in a label, filled. */
const fill = (label: string | undefined, params: Record<string, unknown>) =>
  String(label ?? "").replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );

/** A document and the section's place in it: its lines, its page, its slide, its time in a
 * recording, or its sheet and rows. */
function whereOf(c: Citation, labels: Labels): string {
  const place = c.page
    ? fill(labels.page, { page: c.page })
    : c.slide
      ? fill(labels.slide, { slide: c.slide })
      : c.time !== undefined
        ? fill(labels.time, { time: clock(c.time) })
        : c.sheet !== undefined
          ? c.startRow
            ? fill(labels.rows, { sheet: c.sheet, start: c.startRow, end: c.endRow })
            : c.sheet
          : c.startLine
            ? fill(labels.lines, { start: c.startLine, end: c.endLine })
            : "";
  return place ? `${c.path} · ${place}` : c.path;
}

/** Opens a cited document at the section, in a new tab with Ctrl or Command. */
const openAt = (c: Citation) => (e: MouseEvent) =>
  void openFile(c.uri, {
    place: { ...c, section: c.section },
    newTab: e.ctrlKey || e.metaKey,
  });

const ALL = "*";
const CITE = /\[\[\/[^\]]+\]\]/g;
/** Where a citation's chip goes while its text is made HTML: characters no text uses. */
const PLACE = /\uE000(\d+)\uE001/;
/** The address of a picture elsewhere could tell what the model read: none is loaded by itself. */
const html = createRenderer(undefined, { remote: false });

/** The places of the chips in the words drawn in `root`, each an element of its own. */
function chipsIn(root: HTMLElement): { at: HTMLElement; n: number }[] {
  const chips: { at: HTMLElement; n: number }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const found = PLACE.exec(node.data);
    if (!found) continue;
    const at = document.createElement("span");
    const rest = node.splitText(found.index);
    rest.data = rest.data.slice(found[0].length);
    rest.before(at);
    chips.push({ at, n: Number(found[1]) });
  }
  return chips;
}

/** An answer's text, written in Markdown, each citation a numbered chip that shows its section. */
function AnswerText({ answer, run }: { answer: Answer; run: Run }) {
  const { text, citations } = answer;
  const element = useRef<HTMLDivElement>(null);
  const [chips, setChips] = useState<ReturnType<typeof chipsIn>>([]);
  const marked = useMemo(() => {
    const numbers = new Map(citations.map((c, i) => [c.cite, i + 1]));
    return text.replace(/[\uE000\uE001]/g, "").replace(CITE, (cite) => {
      const n = numbers.get(cite);
      return n ? `\uE000${n}\uE001` : cite;
    });
  }, [text, citations]);
  useLayoutEffect(() => {
    if (!element.current) return;
    element.current.innerHTML = html(marked);
    setChips(chipsIn(element.current));
  }, [marked]);
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: its links hear the keys */}
      <div
        ref={element}
        className="sw-markdown min-w-0 break-words"
        onClick={(e) => {
          const { fileUri: uri, fileSection: section } =
            (e.target as HTMLElement).closest("a")?.dataset ?? {};
          if (!uri) return;
          e.preventDefault();
          void openFile(uri, section ? { place: { section } } : {});
        }}
      />
      {chips.map(({ at, n }, i) => {
        const c = citations[n - 1];
        return (
          c &&
          createPortal(
            <button
              type="button"
              aria-label={`[${n}] ${c.title}`}
              title={`${c.path} · ${c.title}`}
              className="mx-0.5 align-super"
              onClick={() => run("cite", { cite: c.cite })}
            >
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                {n}
              </Badge>
            </button>,
            at,
            `${i}-${n}`,
          )
        );
      })}
    </>
  );
}

/** Whether the member only reads here: nothing is saved, and no editor opens for them. */
const Reader = createContext(false);

type Shown = Citation & { text: string };
/** The section shown, and the answer it was asked for in (`at`), beside whose source it is; `times`
 * it was asked for. */
const Showing = createContext<{
  source: Shown | null;
  at: string | undefined;
  times: number;
  show(at: string | undefined): void;
}>({ source: null, at: undefined, times: 0, show() {} });

/** What a view with answers shows of their sources: `Showing`'s value, and whether the section has no
 * answer's source to stand at (the view was drawn again since). */
function useShowing(source: Shown | null) {
  const [{ at, times }, set] = useState<{ at?: string | undefined; times: number }>({ times: 0 });
  const show = useCallback(
    (at: string | undefined) => set((last) => ({ at, times: last.times + 1 })),
    [],
  );
  return {
    showing: useMemo(() => ({ source, at, times, show }), [source, at, times, show]),
    apart: !!source && !at,
  };
}

function Sources({
  citations,
  labels,
  run,
  shown,
}: {
  citations: Citation[];
  labels: Labels;
  run: Run;
  shown: Shown | null;
}) {
  const reader = useContext(Reader);
  // the section opens where it was asked for, in sight also when a number in the text was pressed
  const card = useRef<HTMLDivElement>(null);
  const { times } = useContext(Showing);
  const cite = shown?.cite;
  useEffect(() => {
    if (times && cite) card.current?.scrollIntoView?.({ block: "nearest" });
  }, [cite, times]);
  if (!citations.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <h5 className="text-xs font-medium uppercase text-muted-foreground">{labels.sources}</h5>
      <ol className="flex flex-col gap-2">
        {citations.map((c, i) => (
          <li
            key={c.cite}
            data-part={`source-${i}`}
            className="border-t pt-2 text-sm first:border-t-0 first:pt-0"
          >
            <div className="flex items-center gap-2">
              <Badge variant="outline">{i + 1}</Badge>
              <span className="font-medium">{c.title}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{whereOf(c, labels)}</p>
            <p className="mt-1 line-clamp-3 text-xs">{c.snippet}</p>
            <div className="mt-1 flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => run("cite", { cite: c.cite })}>
                {labels.show}
              </Button>
              {!reader && (
                <Button size="sm" variant="ghost" onClick={openAt(c)}>
                  {labels.open}
                </Button>
              )}
            </div>
            {shown?.cite === c.cite ? (
              <div ref={card} className="mt-2">
                <SourceCard source={shown} labels={labels} />
              </div>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** An answer's text with its sources, and what it says nothing of. */
function AnswerBody({ answer, labels, run: runs }: { answer: Answer; labels: Labels; run: Run }) {
  const id = useId();
  const { source, at, show } = useContext(Showing);
  const run: Run = (name, context) => {
    if (name === "cite") show(id);
    runs(name, context);
  };
  useEffect(() => () => show(undefined), [show]);
  return (
    <>
      <AnswerText answer={answer} run={run} />
      {answer.mode === "model" && !answer.citations.length ? (
        <p role="note" className="rounded-md border px-3 py-2 text-sm">
          {labels.noSource}
        </p>
      ) : null}
      <Sources
        citations={answer.citations}
        labels={labels}
        run={run}
        shown={at === id ? source : null}
      />
      {answer.unread ? (
        <p className="text-sm text-muted-foreground">
          {fill(labels.notCovered, { count: answer.unread })}
        </p>
      ) : null}
    </>
  );
}

function AnswerCard({
  answer,
  labels,
  run,
  onSave,
  kept,
  onKeep,
}: {
  answer: Answer;
  labels: Labels;
  run: Run;
  onSave?: () => void;
  /** It is saved: said in place of Save. */
  kept?: boolean;
  onKeep?: (() => void) | undefined;
}) {
  const reader = useContext(Reader);
  return (
    <Section data-part="answer">
      <SectionHeader className="flex-col gap-1">
        <SectionTitle>{answer.question}</SectionTitle>
        {answer.mode === "extractive" && answer.citations.length > 0 && (
          <SectionDescription>{labels.quoted}</SectionDescription>
        )}
      </SectionHeader>
      <SectionContent className="gap-3">
        <AnswerBody answer={answer} labels={labels} run={run} />
        {onSave && !reader && answer.citations.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={onSave} disabled={kept}>
              <Icon name={kept ? "check" : "save"} plain />
              {kept ? labels.kept : labels.save}
            </Button>
            {onKeep && (
              <Button size="sm" variant="outline" onClick={onKeep}>
                <Icon name="file-plus" plain />
                {labels.keep}
              </Button>
            )}
          </div>
        )}
      </SectionContent>
    </Section>
  );
}

/** The documents a search leaves out in these wikis, and why. The page asks for them itself, as its
 * member: their names are never in the view's data, which an agent of the member may receive. */
function NotRead({ wikis, labels }: { wikis: Wiki[]; labels: Labels }) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState<UnreadFiles[]>([]);
  const [failed, setFailed] = useState("");
  // asked again whenever the wikis were read again, as their counts are
  const read = JSON.stringify(wikis.map((w) => [w.uri, w.unread, w.indexed]));
  useEffect(() => {
    if (!open || !runCommand) return;
    let current = true;
    runCommand(Unread.id, {
      folders: JSON.parse(read).map(([uri]: [string]) => uri),
      extensions: WIKI_EXTENSIONS,
    }).then(
      (found) => {
        if (!current) return;
        setLeft((found as { indexes: UnreadFiles[] }).indexes);
        setFailed("");
      },
      (e) => current && setFailed(String(e?.message ?? e)),
    );
    return () => {
      current = false;
    };
  }, [open, read]);
  const files = left.flatMap((l) =>
    l.files.map((f) => ({ ...f, path: `${l.project.replace(/^resource:\/\//, "")}/${f.path}` })),
  );
  const more = left.reduce((n, l) => n + l.total, 0) - files.length;
  const count = wikis.reduce((n, w) => n + (w.unread ?? 0), 0);
  if (!count) return null;
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="text-sm text-muted-foreground">
      <CollapsibleTrigger asChild>
        <Button type="button" size="sm" variant="ghost">
          {fill(labels.unread, { count })}
          <Icon name="chevron-down" plain />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {failed && <p role="alert">{failed}</p>}
        <ul className="flex flex-col gap-1 px-3 pt-2">
          {files.map((f) => (
            <li key={f.path} className="flex flex-wrap justify-between gap-x-3">
              <span className="min-w-0 break-all text-foreground">{f.path}</span>
              <span>{labels[f.reason]}</span>
            </li>
          ))}
          {more > 0 && <li>{fill(labels.more, { count: more })}</li>}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** A cited section, as the index holds it. */
function SourceCard({ source, labels }: { source: Shown; labels: Labels }) {
  const reader = useContext(Reader);
  return (
    <Section data-part="shown">
      <SectionHeader className="flex-col gap-1">
        <SectionTitle className="flex items-center gap-2">
          <Icon name="quote" plain />
          {source.title}
        </SectionTitle>
        <SectionDescription>{whereOf(source, labels)}</SectionDescription>
      </SectionHeader>
      <SectionContent>
        <p className="max-h-80 overflow-auto whitespace-pre-wrap text-sm">{source.text}</p>
        {!reader && (
          <Button size="sm" variant="outline" className="self-start" onClick={openAt(source)}>
            {labels.open}
          </Button>
        )}
      </SectionContent>
    </Section>
  );
}

function Saved({
  snapshots,
  open,
  labels,
  run,
}: {
  snapshots: SnapshotInfo[];
  open: Snapshot | null;
  labels: Labels;
  run: Run;
}) {
  const reader = useContext(Reader);
  return (
    <div className="flex flex-col gap-3">
      {snapshots.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels.noSaved}</p>
      ) : (
        <ul className="flex flex-col">
          {snapshots.map((s) => (
            <li key={s.id} data-part={`saved-${s.id}`} className="flex items-center gap-1">
              <Badge variant={s.kind === "report" ? "default" : "secondary"}>
                {s.kind === "report" ? labels.report : labels.answerKind}
              </Badge>
              <Button
                variant="ghost"
                className="flex-1 justify-start truncate"
                onClick={() => run("open-snapshot", { id: s.id })}
              >
                {s.title}
              </Button>
              {!reader && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`${labels.delete} ${s.title}`}
                  onClick={() => run("delete-snapshot", { id: s.id })}
                >
                  <Icon name="trash-2" plain />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open?.answers.map((a, i) => (
        <AnswerCard key={`${open.id}-${i}`} answer={a} labels={labels} run={run} />
      ))}
    </div>
  );
}

/** What the wikis answered, where a call shows it. */
export function WikiAnswer({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const answer = model.result as Answer | undefined;
  const source = (model.source ?? null) as Shown | null;
  const { showing, apart } = useShowing(source);
  if (!answer) return null;
  return (
    <Reader.Provider value={model.reader === true}>
      <Showing.Provider value={showing}>
        <div className="flex flex-col gap-3">
          {answer.mode === "extractive" && (
            <>
              {answer.citations.length > 0 && (
                <p className="text-sm text-muted-foreground">{labels.quoted}</p>
              )}
              <MissingNote
                missing={model.missing as Missing | null}
                onAct={() => runOn(client, surfaceId, "choose", {})}
              />
            </>
          )}
          <AnswerBody
            answer={answer}
            labels={labels}
            run={(name, context = {}) => runOn(client, surfaceId, name, context)}
          />
          {source && apart && <SourceCard source={source} labels={labels} />}
        </div>
      </Showing.Provider>
    </Reader.Provider>
  );
}

/** The wiki's tools (its answer saved, its files read again), and its outline: the answer with its
 * sources, the section shown, and what is saved. An entry shows its tab and goes to its place. */
function useWikiDocument(
  { client, surfaceId }: Pick<ComponentProps, "client" | "surfaceId">,
  model: Record<string, unknown>,
  at: { setTab(tab: string): void; root: RefObject<HTMLDivElement | null> },
) {
  const labels = (model.labels ?? {}) as Labels;
  const answer = (model.answer ?? null) as Answer | null;
  const source = (model.source ?? null) as Citation | null;
  const {
    save = "Save",
    keep = "Add to a Site…",
    reindex = "Index again",
    saved = "Saved",
  } = labels;
  const writes = model.reader !== true;
  const free = model.busy !== true;
  const savable = !!answer?.citations.length;
  const kept = model.kept === true;
  const keeps = model.keeps === true;
  const tools = useMemo<EditorTool[]>(() => {
    if (!writes) return [];
    const run = (name: string) => () => runOn(client, surfaceId, name, {});
    return [
      {
        id: "save",
        label: save,
        icon: "save",
        group: "save",
        menu: "file",
        key: "Ctrl+S",
        enabled: savable && !kept,
        run: run("save"),
      },
      ...(keeps
        ? [
            {
              id: "keep",
              label: keep,
              icon: "file-plus",
              group: "save",
              menu: "file" as const,
              enabled: savable,
              run: run("keep"),
            },
          ]
        : []),
      {
        id: "reindex",
        label: reindex,
        icon: "refresh-cw",
        group: "change",
        menu: "edit",
        enabled: free,
        run: run("reindex"),
      },
    ];
  }, [client, surfaceId, writes, free, savable, kept, keeps, save, keep, reindex]);
  // the same entries while the model says the same
  const listed = JSON.stringify([
    ...(answer
      ? [
          {
            id: "answer",
            label: answer.question,
            children: answer.citations.map((c, i) => ({
              id: `source-${i}`,
              label: `${i + 1}. ${c.title}`,
            })),
          },
        ]
      : []),
    ...(source ? [{ id: "shown", label: source.title }] : []),
    ...(((model.snapshots ?? []) as SnapshotInfo[]).length
      ? [
          {
            id: "saved",
            label: saved,
            children: ((model.snapshots ?? []) as SnapshotInfo[]).map((s) => ({
              id: `saved-${s.id}`,
              label: s.title,
            })),
          },
        ]
      : []),
  ]);
  const { setTab, root } = at;
  const [wanted, setWanted] = useState<{ id: string }>();
  // once its tab is drawn
  useEffect(() => {
    if (!wanted) return;
    const frame = requestAnimationFrame(() => {
      const part = root.current?.querySelector(`[data-part="${CSS.escape(wanted.id)}"]`);
      (part ?? root.current)?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted, root]);
  const outline = useMemo(
    () => ({
      entries: JSON.parse(listed) as OutlineEntry[],
      go(id: string) {
        if (id !== "shown") setTab(id.startsWith("saved") ? "saved" : "answer");
        setWanted({ id });
      },
    }),
    [listed, setTab],
  );
  useDocument(surfaceId, { tools, outline });
}

export function WikiViewer({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const wikis = (model.wikis ?? []) as Wiki[];
  const answer = (model.answer ?? null) as Answer | null;
  const source = (model.source ?? null) as Shown | null;
  const { showing, apart } = useShowing(source);
  const busy = model.busy === true;
  const reader = model.reader === true;
  const [question, setQuestion] = useViewState(surfaceId, "question", "");
  const [wiki, setWiki] = useViewState(surfaceId, "wiki", ALL);
  const run: Run = (name, context = {}) => runOn(client, surfaceId, name, context);
  // the files changed (the runtime marks the view stale): the wikis read again, as this member
  const stale = model.stale as number | undefined;
  useEffect(() => {
    if (stale) runOn(client, surfaceId, "wikis", {});
  }, [stale, client, surfaceId]);
  const ask = (e?: FormEvent) => {
    e?.preventDefault();
    if (!question.trim() || busy) return;
    setTab("answer");
    run("ask", { question, wiki: wiki === ALL ? "" : wiki });
  };
  const [tab, setTab] = useViewState(surfaceId, "tab", "answer");
  const root = useRef<HTMLDivElement>(null);
  useWikiDocument({ client, surfaceId }, model, { setTab, root });
  return (
    <Reader.Provider value={reader}>
      <Showing.Provider value={showing}>
        <ScrollArea className="h-full">
          <div ref={root} className="flex flex-col gap-3 p-1">
            <form className="flex flex-wrap items-center gap-2" onSubmit={ask}>
              <Select value={wiki} onValueChange={setWiki}>
                <SelectTrigger className="w-44" aria-label={labels.all}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{labels.all}</SelectItem>
                  {wikis.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {`${w.id} (${fill(labels.documents, { count: w.documents })})`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="min-w-48 flex-1"
                value={question}
                placeholder={labels.question}
                aria-label={labels.question}
                onChange={(e) => setQuestion(e.target.value)}
              />
              <Button type="submit" disabled={busy || !question.trim()}>
                <Icon name="search" plain />
                {labels.ask}
              </Button>
              {!reader && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => run("reindex")}
                >
                  <Icon name="refresh-cw" plain />
                  {labels.reindex}
                </Button>
              )}
            </form>
            <NotRead
              wikis={wiki === ALL ? wikis : wikis.filter((w) => w.id === wiki)}
              labels={labels}
            />
            <MissingNote
              missing={model.missing as Missing | null}
              onAct={() => void run("choose")}
            />
            {wikis.length === 0 && <p className="text-sm text-muted-foreground">{labels.none}</p>}
            {busy && (
              <p className="animate-pulse text-sm text-muted-foreground">
                {String(model.step || labels.asking)}
              </p>
            )}
            {model.status ? (
              <p role="alert" className="text-sm text-destructive">
                {String(model.status)}
              </p>
            ) : null}
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList>
                <TabsTrigger value="answer">{labels.answer}</TabsTrigger>
                <TabsTrigger value="saved">{labels.saved}</TabsTrigger>
              </TabsList>
              <TabsContent value="answer" className="flex flex-col gap-3">
                {answer ? (
                  <AnswerCard
                    answer={answer}
                    labels={labels}
                    run={run}
                    onSave={() => run("save")}
                    kept={model.kept === true}
                    onKeep={model.keeps === true ? () => run("keep") : undefined}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground">{labels.empty}</p>
                )}
              </TabsContent>
              <TabsContent value="saved">
                <Saved
                  snapshots={(model.snapshots ?? []) as SnapshotInfo[]}
                  open={(model.snapshot ?? null) as Snapshot | null}
                  labels={labels}
                  run={run}
                />
              </TabsContent>
            </Tabs>
            {source && apart && <SourceCard source={source} labels={labels} />}
          </div>
        </ScrollArea>
      </Showing.Provider>
    </Reader.Provider>
  );
}

/** Keeps how to run a command, for what the panel asks as its member. */
export function start(context: ClientContext): void {
  runCommand = context.run;
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(WIKI_VIEWER, WikiViewer);
  renderer.component?.(WIKI_ANSWER, WikiAnswer);
  renderer.surface?.({
    match: (id) => id.startsWith(WIKI_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Wiki"),
    icon: "book-open",
    zone: "main",
  });
}
