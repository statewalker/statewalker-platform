// The collections' client half: the list of the collections, where new ones are made, and one
// collection, its documents with what the search has of each. Both ask with commands, as the
// page's member: a document they may not read is not named to them.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import {
  type Dropped,
  droppedFiles,
  keysFollow,
  openFile,
  useDrop,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import { Button, cn, Icon, Input, ScrollArea, Textarea } from "@statewalker/core.ui.view-shadcn";
import { AddPage, AddText } from "@statewalker/fragment.web-pages/api";
import { sendFiles } from "@statewalker/system.explorer/drop-files";
import { type FileAction, FileActionsFor } from "@statewalker/system.files/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ChangeCollection,
  COLLECTION_PANEL,
  COLLECTIONS_PANEL,
  type Collection,
  type CollectionDocument,
  type FindsNothing,
  ListCollections,
  ListDocuments,
  MakeCollection,
  OwnFolder,
  RemoveCollection,
} from "../src/api.js";

type Labels = Record<string, string>;

/** Runs a command as the page's member; held from the page's start. */
let run: ClientContext["run"] | undefined;

/** The summaries' command, by its id: they are another fragment's, which builds on this one, and an
 * application may have none. */
const OVERVIEW = "org.statewalker.summaries/overview";
interface Overview {
  state: string;
  summary?: string;
  questions?: string[];
  entries: { uri: string; summary?: string }[];
}
/** Opens a chat that rests on a collection: the chat's command, by its id, for the same reason. */
const NEW_CHAT = "org.statewalker.chat/new";
/** As many as an overview tells at most. */
const ALL = { limit: 200, size: 50_000 };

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
  empty,
}: {
  draft: Draft;
  /** Whether it may be saved with no paths. */
  empty?: boolean;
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
          disabled={busy || !draft.title.trim() || !(empty || linesOf(draft.files).length)}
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
  const [refused, setRefused] = useState("");
  const remove = async (collection: string) => {
    try {
      await run?.(RemoveCollection.id, { collection });
      setRefused("");
      reload();
    } catch (e) {
      setRefused(messageOf(e));
    }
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
              empty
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
        <Alert>{failed || refused}</Alert>
        {!answer && !failed && <p className="text-sm text-muted-foreground">{labels.loading}</p>}
        {answer && !answer.collections.length && !draft && (
          <p className="text-sm text-muted-foreground">{labels.none}</p>
        )}
        <ul className="flex flex-col">
          {answer?.collections.map(({ uri, title, files }) => (
            <li key={uri} className="flex items-center gap-1">
              <button
                type="button"
                title={uri}
                className="flex min-w-0 flex-1 flex-col rounded-md px-2 py-1.5 text-start text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                onClick={(e) => void openFile(uri, { newTab: e.ctrlKey || e.metaKey })}
              >
                <span className="truncate font-medium">{title}</span>
                <span className="truncate text-muted-foreground text-xs">{files.join(", ")}</span>
              </button>
              {model.reader !== true && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title={labels.delete}
                  aria-label={`${labels.delete}: ${title}`}
                  onClick={() => void remove(uri)}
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
    nothing?: FindsNothing[];
  }>(ListDocuments.id, { collection }, model.rev);
  const [draft, setDraft] = useViewState<Draft | null>(surfaceId, "change", null, isDraft);
  const states = new Set(answer?.documents.map((d) => d.state));
  const soon = states.has("reading") ? READING_MS : states.has("waiting") ? WAITING_MS : 0;
  useEffect(() => {
    if (!soon) return;
    const timer = setInterval(reload, soon);
    return () => clearInterval(timer);
  }, [soon, reload]);
  // what the documents are about, where an owner has them summed up
  const { answer: about, reload: tell } = useAnswer<Overview>(
    OVERVIEW,
    { uri: collection, ...ALL },
    `${model.rev} ${answer?.documents.length}`,
  );
  const making = about?.state === "making";
  useEffect(() => {
    if (!making) return;
    const timer = setInterval(tell, WAITING_MS);
    return () => clearInterval(timer);
  }, [making, tell]);
  const summaries = new Map(about?.entries.map((e) => [e.uri, e.summary]));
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
  /** Takes `instead` where the collection says `file`, which finds nothing. */
  const mend = async (file: string, instead: string) => {
    setRefused("");
    try {
      await run?.(ChangeCollection.id, { collection, add: [instead], remove: [file] });
      reload();
    } catch (e) {
      setRefused(messageOf(e));
    }
  };
  const [adding, setAdding] = useState(false);
  const [refused, setRefused] = useState("");
  /** Runs `add` with the collection's own folder, and shows what it takes then. */
  const add = async (into: (folder: string) => Promise<unknown>) => {
    setAdding(true);
    setRefused("");
    try {
      const own = (await run?.(OwnFolder.id, { collection })) as { folder: string } | undefined;
      if (own) await into(own.folder);
    } catch (e) {
      setRefused(messageOf(e));
    } finally {
      setAdding(false);
      reload();
    }
  };
  const send = (files: Dropped) =>
    add((folder) =>
      sendFiles(files, folder, (count) =>
        String(labels.sending ?? "").replace("{count}", String(count)),
      ),
    );
  const { over, props: dropped } = useDrop(
    { client, surfaceId },
    collection || undefined,
    (files) => {
      const read = droppedFiles(files); // now, in the drop
      void read.then(send, (e) => setRefused(messageOf(e)));
    },
    true,
  );
  const asks = model.asks === true;
  const ask = (draft?: string) => {
    setRefused("");
    keysFollow();
    void Promise.resolve(run?.(NEW_CHAT, { collection, ...(draft ? { draft } : {}) })).catch((e) =>
      setRefused(messageOf(e)),
    );
  };
  const chooser = useRef<HTMLInputElement>(null);
  // what other fragments add to a folder: a web page, a pasted text
  const offered = useAnswer<{ actions: FileAction[] }>(
    FileActionsFor.id,
    { uris: [collection.replace(/\/[^/]*$/, "")] },
    0,
  ).answer?.actions.filter(({ command }) => command === AddPage.id || command === AddText.id);
  if (!answer)
    return failed ? (
      <Alert>{failed}</Alert>
    ) : (
      <p className="text-sm text-muted-foreground">{labels.loading}</p>
    );
  const { title, files } = answer.collection;
  return (
    <div
      className={cn("flex min-h-full flex-col gap-3 rounded-md", over && "bg-accent")}
      {...dropped}
    >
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
      {!!answer.nothing?.length && !draft && (
        <ul aria-label={title} className="flex flex-col gap-1 text-sm">
          {answer.nothing.map(({ file, instead }) => (
            <li key={file} className="flex flex-wrap items-center gap-2">
              <Icon name="alert" plain className="size-4 shrink-0 text-destructive" />
              <span className="min-w-0 break-words">{labels.nothing?.replace("{file}", file)}</span>
              {instead && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-auto max-w-full whitespace-normal text-start"
                  onClick={() => void mend(file, instead)}
                >
                  {labels.instead?.replace("{file}", instead)}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <input
          ref={chooser}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])].map((file) => ({ path: file.name, file }));
            e.target.value = "";
            if (files.length) void send({ files, folders: [] });
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={adding}
          onClick={() => chooser.current?.click()}
        >
          <Icon name="upload" plain />
          {labels.addFiles}
        </Button>
        {offered?.map(({ command, title, icon }) => (
          <Button
            key={command}
            type="button"
            size="sm"
            variant="outline"
            disabled={adding}
            onClick={() => void add((folder) => Promise.resolve(run?.(command, { folder })))}
          >
            {icon && <Icon name={icon} plain />}
            {title}
          </Button>
        ))}
      </div>
      {answer.documents.length > 0 && (
        <p className="text-sm text-muted-foreground">{labels.drop}</p>
      )}
      <Alert>{refused || failed}</Alert>
      {about?.summary && (
        <section aria-label={labels.summary} className="flex flex-col gap-1">
          <h3 className="text-muted-foreground text-xs">{labels.summary}</h3>
          <p className="text-sm">{about.summary}</p>
        </section>
      )}
      {asks && answer.documents.length > 0 && (
        <div className="flex flex-col items-start gap-1">
          <Button type="button" size="sm" variant="outline" onClick={() => ask()}>
            <Icon name="messages-square" plain />
            {labels.ask}
          </Button>
          {about?.questions?.map((question) => (
            <Button
              key={question}
              type="button"
              size="sm"
              variant="ghost"
              className="h-auto max-w-full whitespace-normal py-1.5 text-start"
              onClick={() => ask(question)}
            >
              {question}
            </Button>
          ))}
        </div>
      )}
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
              {summaries.get(document.uri) && (
                <span className="line-clamp-2 w-full text-muted-foreground text-xs">
                  {summaries.get(document.uri)}
                </span>
              )}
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
