// The wiki fragment's client half (statewalker/statewalker-platform#313; sandclaw's wiki-viewer):
// WikiViewer, a component of webrun-views-react's tree that draws the viewer's whole data model
// with the shadcn kit. The ask form (a wiki or all), the answer with its citations as numbered
// chips and its sources (show the section, open the document), a cited section's text, and the
// saved answers and reports.

import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { openFile, runOn, useModel } from "@statewalker/core.shell.browser";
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
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, Fragment, type MouseEvent, useEffect, useState } from "react";
import {
  type Answer,
  type Citation,
  type Snapshot,
  type SnapshotInfo,
  WIKI_VIEW_PREFIX,
  WIKI_VIEWER,
  type Wiki,
} from "../src/api.js";

type Labels = Record<string, string>;
type Run = (name: string, context?: object) => void;

/** `{name}` in a label, filled. */
const fill = (label: string | undefined, params: Record<string, unknown>) =>
  String(label ?? "").replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );

/** A document and the section's place in it: its lines, its page, its slide, or its sheet and rows. */
function whereOf(c: Citation, labels: Labels): string {
  const place = c.page
    ? fill(labels.page, { page: c.page })
    : c.slide
      ? fill(labels.slide, { slide: c.slide })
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
const CITE = /(\[\[\/[^\]]+\]\])/g;

/** An answer's text, each citation a numbered chip that shows its section. */
function AnswerText({ answer, run }: { answer: Answer; run: Run }) {
  const index = new Map(answer.citations.map((c, i) => [c.cite, i + 1]));
  return (
    <p className="whitespace-pre-wrap text-sm leading-relaxed">
      {answer.text.split(CITE).map((part, i) => {
        const n = index.get(part);
        const c = n ? answer.citations[n - 1] : undefined;
        if (!c) return <Fragment key={`${i}-${part}`}>{part}</Fragment>;
        return (
          <button
            key={`${i}-${part}`}
            type="button"
            aria-label={`[${n}] ${c.title}`}
            title={`${c.path} · ${c.title}`}
            className="mx-0.5 align-super"
            onClick={() => run("cite", { cite: c.cite })}
          >
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              {n}
            </Badge>
          </button>
        );
      })}
    </p>
  );
}

function Sources({ citations, labels, run }: { citations: Citation[]; labels: Labels; run: Run }) {
  if (!citations.length) return null;
  return (
    <div className="flex flex-col gap-2">
      <h5 className="text-xs font-medium uppercase text-muted-foreground">{labels.sources}</h5>
      <ol className="flex flex-col gap-2">
        {citations.map((c, i) => (
          <li key={c.cite} className="rounded-md border p-2 text-sm">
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
              <Button size="sm" variant="ghost" onClick={openAt(c)}>
                {labels.open}
              </Button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function AnswerCard({
  answer,
  labels,
  run,
  onSave,
}: {
  answer: Answer;
  labels: Labels;
  run: Run;
  onSave?: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{answer.question}</CardTitle>
        {answer.mode === "extractive" && answer.citations.length > 0 && (
          <CardDescription>{labels.quoted}</CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <AnswerText answer={answer} run={run} />
        <Sources citations={answer.citations} labels={labels} run={run} />
        {onSave && answer.citations.length > 0 && (
          <Button size="sm" variant="outline" className="self-start" onClick={onSave}>
            <Icon name="save" plain />
            {labels.save}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** A cited section, as the index holds it. */
function SourceCard({ source, labels }: { source: Citation & { text: string }; labels: Labels }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon name="quote" plain />
          {source.title}
        </CardTitle>
        <CardDescription>{whereOf(source, labels)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <p className="max-h-80 overflow-auto whitespace-pre-wrap text-sm">{source.text}</p>
        <Button size="sm" variant="outline" className="self-start" onClick={openAt(source)}>
          {labels.open}
        </Button>
      </CardContent>
    </Card>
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
  return (
    <div className="flex flex-col gap-3">
      {snapshots.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels.noSaved}</p>
      ) : (
        <ul className="flex flex-col">
          {snapshots.map((s) => (
            <li key={s.id} className="flex items-center gap-1">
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
              <Button
                size="icon"
                variant="ghost"
                aria-label={`${labels.delete} ${s.title}`}
                onClick={() => run("delete-snapshot", { id: s.id })}
              >
                <Icon name="trash-2" plain />
              </Button>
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

export function WikiViewer({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const wikis = (model.wikis ?? []) as Wiki[];
  const answer = (model.answer ?? null) as Answer | null;
  const source = (model.source ?? null) as (Citation & { text: string }) | null;
  const busy = model.busy === true;
  const [question, setQuestion] = useState("");
  const [wiki, setWiki] = useState(ALL);
  const run: Run = (name, context = {}) => runOn(client, surfaceId, name, context);
  // the files changed (the runtime marks the view stale): the wikis read again, as this member
  const stale = model.stale as number | undefined;
  useEffect(() => {
    if (stale) runOn(client, surfaceId, "wikis", {});
  }, [stale, client, surfaceId]);
  const ask = (e?: FormEvent) => {
    e?.preventDefault();
    if (!question.trim() || busy) return;
    run("ask", { question, wiki: wiki === ALL ? "" : wiki });
  };
  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-3 p-1">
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
          <Button type="button" variant="ghost" disabled={busy} onClick={() => run("reindex")}>
            <Icon name="refresh-cw" plain />
            {labels.reindex}
          </Button>
        </form>
        {wikis.length === 0 && <p className="text-sm text-muted-foreground">{labels.none}</p>}
        {busy && <p className="animate-pulse text-sm text-muted-foreground">{labels.asking}</p>}
        {model.status ? (
          <p role="alert" className="text-sm text-destructive">
            {String(model.status)}
          </p>
        ) : null}
        <Tabs defaultValue="answer">
          <TabsList>
            <TabsTrigger value="answer">{labels.answer}</TabsTrigger>
            <TabsTrigger value="saved">{labels.saved}</TabsTrigger>
          </TabsList>
          <TabsContent value="answer" className="flex flex-col gap-3">
            {answer ? (
              <AnswerCard answer={answer} labels={labels} run={run} onSave={() => run("save")} />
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
        {source && <SourceCard source={source} labels={labels} />}
      </div>
    </ScrollArea>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(WIKI_VIEWER, WikiViewer);
  renderer.surface?.({
    match: (id) => id.startsWith(WIKI_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Wiki"),
    icon: "library",
    zone: "main",
  });
}
