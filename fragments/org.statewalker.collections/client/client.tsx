// The collections' client half: the list of the collections, where new ones are made, and one
// collection, its documents with what the search has of each. Both ask with commands, as the
// page's member: a document they may not read is not named to them.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { openFile, useModel, useViewState } from "@statewalker/core.shell.browser";
import { Button, Icon, Input, ScrollArea, Textarea } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ChangeCollection,
  COLLECTION_PANEL,
  COLLECTIONS_PANEL,
  type Collection,
  type CollectionDocument,
  ListCollections,
  ListDocuments,
  MakeCollection,
} from "../src/api.js";

type Labels = Record<string, string>;

/** Runs a command as the page's member; held from the page's start. */
let run: ClientContext["run"] | undefined;

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** How soon the documents are asked for again while the search reads some, and while some wait for
 * it (ms). */
const READING_MS = 3000;
const WAITING_MS = 10_000;

/** What a command answers, asked again when `again` changes or `reload` is called; an answer that
 * comes after a newer question is dropped. */
function useAnswer<T>(id: string, input: object, again: unknown) {
  const [answer, setAnswer] = useState<T>();
  const [failed, setFailed] = useState("");
  const asked = useRef(0);
  const given = JSON.stringify(input);
  const reload = useCallback(() => {
    const turn = ++asked.current;
    Promise.resolve(run?.(id, JSON.parse(given))).then(
      (value) => {
        if (turn !== asked.current) return;
        setAnswer(value as T);
        setFailed("");
      },
      (e) => turn === asked.current && setFailed(messageOf(e)),
    );
  }, [id, given]);
  useEffect(() => {
    reload();
    return () => {
      asked.current++;
    };
  }, [reload, again]);
  return { answer, failed, reload };
}

interface Draft {
  title: string;
  files: string;
}
const isDraft = (value: unknown) =>
  value === null ||
  (typeof (value as Draft)?.title === "string" && typeof (value as Draft)?.files === "string");
const linesOf = (files: string) => files.split("\n").flatMap((line) => line.trim() || []);

/** The title and the paths, in a form: `save` answers whether it is done. */
function Form({
  draft,
  labels,
  change,
  save,
  cancel,
}: {
  draft: Draft;
  labels: Labels;
  change: (draft: Draft) => void;
  save: (draft: Draft) => Promise<void>;
  cancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFailed("");
    try {
      await save(draft);
    } catch (error) {
      setFailed(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="flex flex-col gap-2" onSubmit={submit}>
      <Input
        value={draft.title}
        placeholder={labels.title}
        aria-label={labels.title}
        onChange={(e) => change({ ...draft, title: e.target.value })}
      />
      <Textarea
        className="min-h-24 font-mono text-sm"
        value={draft.files}
        placeholder={labels.files}
        aria-label={labels.files}
        spellCheck={false}
        onChange={(e) => change({ ...draft, files: e.target.value })}
      />
      <p className="text-sm text-muted-foreground">{labels.hint}</p>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {failed}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={busy || !draft.title.trim() || !linesOf(draft.files).length}
        >
          {labels.save}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={cancel}>
          {labels.cancel}
        </Button>
      </div>
    </form>
  );
}

const Alert = ({ children }: { children: string }) =>
  children ? (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  ) : null;

export function CollectionsPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const { answer, failed, reload } = useAnswer<{ collections: Collection[] }>(
    ListCollections.id,
    {},
    model.rev,
  );
  const [draft, setDraft] = useViewState<Draft | null>(surfaceId, "new", null, isDraft);
  const make = async ({ title, files }: Draft) => {
    const made = (await run?.(MakeCollection.id, { title, files: linesOf(files) })) as Collection;
    setDraft(null);
    reload();
    await openFile(made.uri);
  };
  return (
    <ScrollArea className="h-full [&>div>div]:!block">
      <div className="flex flex-col gap-3 p-1">
        {model.reader !== true &&
          (draft ? (
            <Form
              draft={draft}
              labels={labels}
              change={setDraft}
              save={make}
              cancel={() => setDraft(null)}
            />
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => setDraft({ title: "", files: "" })}
            >
              <Icon name="plus" plain />
              {labels.new}
            </Button>
          ))}
        <Alert>{failed}</Alert>
        {!answer && !failed && <p className="text-sm text-muted-foreground">{labels.loading}</p>}
        {answer && !answer.collections.length && !draft && (
          <p className="text-sm text-muted-foreground">{labels.none}</p>
        )}
        <ul className="flex flex-col">
          {answer?.collections.map(({ uri, title, files }) => (
            <li key={uri}>
              <button
                type="button"
                title={uri}
                className="flex w-full min-w-0 flex-col rounded-md px-2 py-1.5 text-start text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                onClick={(e) => void openFile(uri, { newTab: e.ctrlKey || e.metaKey })}
              >
                <span className="truncate font-medium">{title}</span>
                <span className="truncate text-muted-foreground text-xs">{files.join(", ")}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ScrollArea>
  );
}

/** What is said of a document that the search has not read; "" of one it has. */
const saidOf = ({ state, reason }: CollectionDocument, labels: Labels): string =>
  !state || state === "read" ? "" : (labels[(state === "unread" && reason) || state] ?? "");

export function CollectionPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const collection = String(model.uri ?? "");
  const { answer, failed, reload } = useAnswer<{
    collection: Collection;
    documents: CollectionDocument[];
    partial: boolean;
  }>(ListDocuments.id, { collection }, model.rev);
  const [draft, setDraft] = useViewState<Draft | null>(surfaceId, "change", null, isDraft);
  const states = new Set(answer?.documents.map((d) => d.state));
  const soon = states.has("reading") ? READING_MS : states.has("waiting") ? WAITING_MS : 0;
  useEffect(() => {
    if (!soon) return;
    const timer = setInterval(reload, soon);
    return () => clearInterval(timer);
  }, [soon, reload]);
  const save = async ({ title, files }: Draft) => {
    const before = answer?.collection.files ?? [];
    const after = linesOf(files);
    await run?.(ChangeCollection.id, {
      collection,
      title,
      add: after.filter((file) => !before.includes(file)),
      remove: before.filter((file) => !after.includes(file)),
    });
    setDraft(null);
    reload();
  };
  if (!answer)
    return failed ? (
      <Alert>{failed}</Alert>
    ) : (
      <p className="text-sm text-muted-foreground">{labels.loading}</p>
    );
  const { title, files } = answer.collection;
  return (
    <div className="flex flex-col gap-3">
      {draft ? (
        <Form
          draft={draft}
          labels={labels}
          change={setDraft}
          save={save}
          cancel={() => setDraft(null)}
        />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-medium">{title}</h2>
            <p className="break-words font-mono text-muted-foreground text-xs">
              {files.join(", ")}
            </p>
          </div>
          <div className="flex gap-1">
            <Button type="button" size="sm" variant="ghost" onClick={reload}>
              <Icon name="refresh-cw" plain />
              {labels.again}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setDraft({ title, files: files.join("\n") })}
            >
              {labels.edit}
            </Button>
          </div>
        </div>
      )}
      <Alert>{failed}</Alert>
      <p className="text-sm text-muted-foreground">
        {answer.documents.length
          ? labels.documents?.replace("{count}", String(answer.documents.length))
          : labels.empty}
        {answer.partial && ` ${labels.partial}`}
      </p>
      <ul className="flex flex-col">
        {answer.documents.map((document) => (
          <li key={document.uri}>
            <button
              type="button"
              className="flex w-full min-w-0 flex-wrap items-baseline justify-between gap-x-3 rounded-md px-2 py-1 text-start text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              onClick={(e) => void openFile(document.uri, { newTab: e.ctrlKey || e.metaKey })}
            >
              <span className="min-w-0 break-all">{document.path}</span>
              <span className="text-muted-foreground text-xs">{saidOf(document, labels)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Registers the components; a view's tab (its title and icon) comes with its view type. */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(COLLECTIONS_PANEL, CollectionsPanel);
  renderer.component?.(COLLECTION_PANEL, CollectionPanel);
}

/** Keeps how to run a command, for what the panels ask as their member. */
export function start(context: ClientContext): void {
  run = context.run;
}
