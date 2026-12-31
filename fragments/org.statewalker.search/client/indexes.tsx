// The panel of the indexes: each project's index, what it is made of and how far each kind is, the
// files it takes and those it left out. What it shows and what it changes go through commands as the
// page's member: nothing of it is in the view's data, which an agent of the member may receive too.

import { plainUri, uriPath } from "@statewalker/core.sdk";
import type { ClientContext } from "@statewalker/core.sdk/client";
import { useModel, useViewState } from "@statewalker/core.shell.browser";
import { Button, Icon, Input, ScrollArea, Switch } from "@statewalker/core.ui.view-shadcn";
import { Projects } from "@statewalker/system.files/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  CreateIndex,
  type IndexKind,
  type IndexStatus,
  Reindex,
  RemoveIndex,
  Status,
  Unread,
  type UnreadFiles,
  UpdateIndex,
} from "../src/api.js";
import { asMember, fill, type Labels, LeftOut } from "./shared.js";

/** How often the panel asks again while an index is being made (ms). */
const WORKING_MS = 2000;
/** How soon it asks again after it got no answer (ms). */
const FAILED_MS = 5000;

/** A project's index as the panel shows it. */
interface Row extends IndexStatus {
  name: string;
  /** Whether it is a project, which keeps choices: a Mount's other files have an index too. */
  chosen: boolean;
  left: Pick<UnreadFiles, "files" | "total" | "partial">;
}

async function rowsOf(run: ClientContext["run"]): Promise<Row[]> {
  const [{ indexes }, unread, { projects }] = (await Promise.all([
    run(Status.id, {}),
    run(Unread.id, {}),
    run(Projects.id, {}),
  ])) as [
    { indexes: IndexStatus[] },
    { indexes: UnreadFiles[] },
    { projects: { uri: string; name: string }[] },
  ];
  const left = new Map(unread.indexes.map((u) => [u.project, u]));
  const names = new Map(projects.map((p) => [plainUri(p.uri.replace(/\/+$/, "")), p.name]));
  return indexes.map((status) => ({
    ...status,
    name: names.get(status.project) ?? status.project.replace(/^resource:\/\//, ""),
    chosen: names.has(status.project),
    left: left.get(status.project) ?? { files: [], total: 0, partial: false },
  }));
}

/** The kinds that a project's index is made of at this moment. */
async function kindsOf(project: string): Promise<IndexKind[]> {
  const now = (await asMember()?.(Status.id, { under: uriPath(project) })) as
    | { indexes: IndexStatus[] }
    | undefined;
  return now?.indexes.find((i) => i.project === project)?.kinds ?? [];
}

/** The kinds chosen beside the words, which every index has. */
const EXTRA = ["meaning", "parts"] as const;

/** Whether something of the index is still being made: a file that failed is waited for no more. */
const unfinished = (row: Row) =>
  row.on &&
  (row.working ||
    EXTRA.some((kind) => (row[kind] ?? row.documents) + (row.failed ?? 0) < row.documents));

const listOf = (text: string) => text.split(/[,;]/).flatMap((part) => part.trim() || []);

const FILES = ["extensions", "exclude"] as const;
type Files = Record<(typeof FILES)[number], string>;

/** What is typed in the form of an index's files, until it is saved, and what it started from. */
interface Draft extends Files {
  of: Files;
}
const areFiles = (value: unknown) =>
  FILES.every((k) => typeof (value as Files | null | undefined)?.[k] === "string");
const isDraft = (value: unknown) => areFiles(value) && areFiles((value as Draft).of);

/** Which files an index takes: said, and chosen in a form. */
function FilesTaken({
  surfaceId,
  row,
  labels,
  busy,
  save,
}: {
  surfaceId: string;
  row: Row;
  labels: Labels;
  busy: boolean;
  /** Absent for a member who may not choose. */
  save?: (files: Partial<Record<keyof Files, string[]>>) => Promise<boolean>;
}) {
  const part = `files:${row.project}`;
  const [draft, setDraft] = useViewState<Draft | null>(surfaceId, part, null, isDraft);
  const started = (): Draft => {
    const of = {
      extensions: row.extensions?.join(", ") ?? "",
      exclude: row.exclude?.join(", ") ?? "",
    };
    return { ...of, of };
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    // only what was changed here: the other may have been chosen anew by someone else since
    const changed = FILES.filter((k) => draft[k] !== draft.of[k]);
    const files = Object.fromEntries(changed.map((k) => [k, listOf(draft[k])]));
    if (!changed.length || (await save?.(files))) setDraft(null);
  };
  const said = [
    row.extensions ? fill(labels.only, { list: row.extensions.join(", ") }) : labels.all,
    ...(row.exclude ? [fill(labels.without, { list: row.exclude.join(", ") })] : []),
  ].join("; ");
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 break-words text-muted-foreground">{said}</span>
        {save && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-expanded={!!draft}
            aria-label={`${labels.choose} ${row.name}`}
            onClick={() => setDraft(draft ? null : started())}
          >
            {labels.choose}
          </Button>
        )}
      </div>
      {draft && save && (
        <form className="flex flex-col gap-2" onSubmit={submit}>
          <Input
            value={draft.extensions}
            placeholder={labels.extensions}
            aria-label={labels.extensions}
            onChange={(e) => setDraft({ ...draft, extensions: e.target.value })}
          />
          <Input
            value={draft.exclude}
            placeholder={labels.exclude}
            aria-label={labels.exclude}
            onChange={(e) => setDraft({ ...draft, exclude: e.target.value })}
          />
          <Button type="submit" size="sm" className="self-start" disabled={busy}>
            {labels.save}
          </Button>
        </form>
      )}
    </div>
  );
}

/** Runs a command on a project's index; whether it did. `args` may be read first. */
type Act = (command: { id: string }, args: object | (() => Promise<object>)) => Promise<boolean>;

function IndexItem({
  surfaceId,
  row,
  labels,
  reader,
  busy,
  error,
  act,
}: {
  surfaceId: string;
  row: Row;
  labels: Labels;
  reader: boolean;
  /** A command of this row runs. */
  busy: boolean;
  error?: string;
  act: Act;
}) {
  const { project, name, kinds, documents } = row;
  const chooses = !reader && row.chosen;
  const progressOf = (kind: (typeof EXTRA)[number]) => {
    if (!kinds.includes(kind)) return "";
    const made = row[kind];
    if (made === undefined) return kind === "meaning" ? labels.noModel : "";
    return fill(labels.progress, { count: made, total: documents });
  };
  // the others stay as they are now, which may not be as they are shown
  const turn = (kind: IndexKind, on: boolean) =>
    on
      ? act(UpdateIndex, async () => ({ project, kinds: [...(await kindsOf(project)), kind] }))
      : act(RemoveIndex, { project, kinds: [kind] });
  return (
    <li className="flex flex-col gap-2 border-b py-3 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 truncate text-sm font-medium" title={project}>
          {name}
        </h3>
        <Switch
          checked={row.on}
          disabled={!chooses || busy}
          aria-label={`${labels.on} ${name}`}
          onCheckedChange={(on) => void act(on ? CreateIndex : RemoveIndex, { project })}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!row.on ? (
        <p className="text-sm text-muted-foreground">{labels.off}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {row.indexed
              ? `${fill(labels.files, { count: documents, blocks: row.blocks })} · ${fill(labels.checked, { when: new Date(row.indexed).toLocaleString(document.documentElement.lang || undefined) })}`
              : labels.waiting}
            {row.working && <span className="animate-pulse"> · {labels.working}</span>}
          </p>
          <ul className="flex flex-col gap-1 text-sm">
            <li className="flex min-h-5 items-center justify-between gap-2">
              <span>{labels.words}</span>
              <span className="text-muted-foreground">{labels.always}</span>
            </li>
            {EXTRA.map((kind) => (
              <li key={kind} className="flex min-h-5 items-center justify-between gap-2">
                <span className="min-w-0">
                  {labels[kind]}
                  <span className="ms-2 text-muted-foreground">{progressOf(kind)}</span>
                </span>
                <Switch
                  checked={kinds.includes(kind)}
                  disabled={!chooses || busy}
                  aria-label={`${labels[kind]} ${name}`}
                  onCheckedChange={(on) => void turn(kind, on)}
                />
              </li>
            ))}
          </ul>
          {row.chosen ? (
            <FilesTaken
              surfaceId={surfaceId}
              row={row}
              labels={labels}
              busy={busy}
              {...(chooses ? { save: (files) => act(UpdateIndex, { project, ...files }) } : {})}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{labels.notProject}</p>
          )}
          <LeftOut {...row.left} labels={labels} />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            disabled={busy || row.working}
            aria-label={`${labels.refresh} ${name}`}
            onClick={() => void act(Reindex, { under: uriPath(project), wait: false })}
          >
            <Icon name="refresh-cw" plain className={row.working ? "animate-spin" : undefined} />
            {labels.refresh}
          </Button>
        </>
      )}
    </li>
  );
}

export function IndexesPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState("");
  /** How many times it was answered or not: each says whether to ask again. */
  const [answers, setAnswers] = useState(0);
  /** The projects a command runs on. */
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<{ project: string; text: string } | null>(null);
  const asked = useRef(0);
  /** How many times more to ask after a choice: what it starts may not have started yet. */
  const settling = useRef(0);
  const ask = useCallback(async () => {
    const run = asMember();
    if (!run) return;
    const turn = ++asked.current;
    try {
      const found = await rowsOf(run);
      if (turn !== asked.current) return;
      setRows(found);
      setFailed("");
    } catch (e) {
      if (turn !== asked.current) return;
      setFailed(String((e as Error)?.message ?? e) || "?");
    }
    setAnswers((n) => n + 1);
  }, []);
  useEffect(() => {
    void ask();
    return () => {
      asked.current++;
    };
  }, [ask]);
  // an index is made in the background: asked again until it is whole, and after no answer
  useEffect(() => {
    if (!answers) return;
    if (!failed && !rows?.some(unfinished) && settling.current-- <= 0) return;
    const timer = setTimeout(() => void ask(), failed ? FAILED_MS : WORKING_MS);
    return () => clearTimeout(timer);
  }, [answers, ask]);
  /** Runs a command on a project's index, and shows the indexes as they are then. */
  const act =
    (project: string): Act =>
    async (command, args) => {
      setBusy((others) => new Set(others).add(project));
      setError((last) => (last?.project === project ? null : last));
      try {
        await asMember()?.(command.id, typeof args === "function" ? await args() : args);
        settling.current = 2;
        return true;
      } catch (e) {
        setError({ project, text: String((e as Error)?.message ?? e) });
        return false;
      } finally {
        await ask();
        setBusy((all) => new Set([...all].filter((p) => p !== project)));
      }
    };
  return (
    // a scroll area lays its content out as a table, as wide as its longest line
    <ScrollArea className="h-full [&>div>div]:!block">
      <div className="flex flex-col gap-2 p-1">
        <p className="text-sm text-muted-foreground">{labels.hint}</p>
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {failed}
          </p>
        )}
        {rows?.length === 0 && <p className="text-sm text-muted-foreground">{labels.none}</p>}
        <ul className="flex flex-col">
          {rows?.map((row) => (
            <IndexItem
              surfaceId={surfaceId}
              key={row.project}
              row={row}
              labels={labels}
              reader={model.reader === true}
              busy={busy.has(row.project)}
              {...(error?.project === row.project ? { error: error.text } : {})}
              act={act(row.project)}
            />
          ))}
        </ul>
      </div>
    </ScrollArea>
  );
}
