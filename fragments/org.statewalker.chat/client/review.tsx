// What the session's agent wants to change, waiting for its member's review
// (statewalker/statewalker-root#1241): a list above the message field, each change with what it would
// do, accepted or discarded one at a time or all together.

import { shownPath } from "@statewalker/core.sdk";
import type { ClientContext } from "@statewalker/core.sdk/client";
import { Button, cn, Icon } from "@statewalker/core.ui.view-shadcn";
import {
  DecideCalls,
  ShowWaitingFile,
  type WaitingCall,
  type WaitingFile,
} from "@statewalker/fragment.assistant/api";
import { useState } from "react";
import { OpenSession, ReviewChanges, type ReviewedChange, type ReviewGroup } from "../src/api.js";

type Labels = Record<string, string>;

/** The most of a change's text that is shown (characters). */
const SHOWN = 20_000;

const count = (label: string | undefined, n: number) => label?.replace("{count}", String(n));

/** What a change is about, in a few words: its first argument, a file by its path. */
const subject = ({ about }: WaitingCall): string => {
  const first = (about.split("\n")[0] ?? "").replace(/^[^:]*: /, "");
  return first.startsWith("resource://") ? shownPath(first) : first;
};

/** Accept and Discard of one change. */
function Decide({
  named,
  labels,
  disabled,
  decide,
}: {
  named: string;
  labels: Labels;
  disabled: boolean;
  decide: (accept: boolean) => void;
}) {
  return [true, false].map((accept) => (
    <Button
      key={String(accept)}
      size="icon-sm"
      variant="ghost"
      disabled={disabled}
      aria-label={`${accept ? labels.accept : labels.discard}: ${named}`}
      title={accept ? labels.accept : labels.discard}
      onClick={() => decide(accept)}
    >
      <Icon name={accept ? "check" : "x"} plain />
    </Button>
  ));
}

const ROW = "flex flex-col gap-1 border-t px-2 py-1";
const Failed = ({ text }: { text: string | undefined }) => (
  <p role="alert" className="ps-7 text-destructive text-sm">
    {text}
  </p>
);

/** One call: its command and first words, unfolded what it would do. */
function Call({
  call,
  labels,
  disabled,
  decide,
}: {
  call: WaitingCall;
  labels: Labels;
  disabled: boolean;
  decide: (accept: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const text = call.changes ?? call.about;
  const title = call.title.replace(/…$/, "");
  return (
    <li className={ROW}>
      <div className="flex items-center gap-1">
        <Button
          size="sm"
          variant="ghost"
          className="min-w-0 flex-1 justify-start px-1"
          aria-expanded={open}
          title={labels.details}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "chevron-down" : "chevron-right"} plain />
          <span className="shrink-0">{title}</span>
          <span className="truncate font-normal text-muted-foreground">{subject(call)}</span>
        </Button>
        <Decide
          named={`${title} ${subject(call)}`.trim()}
          labels={labels}
          disabled={disabled}
          decide={decide}
        />
      </div>
      {call.failed !== undefined && <Failed text={call.failed || labels.started} />}
      {open && (
        <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words ps-7 font-mono text-xs">
          {text.slice(0, SHOWN)}
          {text.length > SHOWN && (
            <span className="block text-muted-foreground">
              {count(labels.cut, text.length - SHOWN)}
            </span>
          )}
        </pre>
      )}
    </li>
  );
}

const CHANGE = {
  new: ["file-plus", "fileNew"],
  changed: ["file-pen", "fileChanged"],
  deleted: ["trash-2", "fileDeleted"],
} as const;

/** One file of the draft: it opens beside the file as it is now. */
function DraftFile({
  file,
  labels,
  disabled,
  decide,
  show,
}: {
  file: WaitingFile;
  labels: Labels;
  disabled: boolean;
  decide: (accept: boolean) => void;
  show: () => void;
}) {
  const [icon, label] = CHANGE[file.change];
  const path = shownPath(file.uri);
  const what = (
    <>
      <Icon name={icon} plain />
      <span className="truncate">{path}</span>
      <span className="shrink-0 font-normal text-muted-foreground">{labels[label]}</span>
    </>
  );
  return (
    <li className={ROW}>
      <div className="flex items-center gap-1">
        {file.folder ? (
          <span className="flex min-w-0 flex-1 items-center gap-2 px-1 text-sm">{what}</span>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="min-w-0 flex-1 justify-start px-1"
            title={labels.showFile}
            onClick={show}
          >
            {what}
          </Button>
        )}
        <Decide named={path} labels={labels} disabled={disabled} decide={decide} />
      </div>
      {file.failed && <Failed text={file.failed} />}
    </li>
  );
}

export function Review({
  session,
  thread,
  calls,
  files,
  labels,
  run,
}: {
  session: string;
  /** The conversation, where it is in no chat (`session` is ""). */
  thread?: string;
  calls: WaitingCall[];
  files: WaitingFile[];
  labels: Labels;
  run: ClientContext["run"];
}) {
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState("");
  /** Files changed since, of what was accepted: asked about. */
  const [asked, setAsked] = useState<{
    ids: string[];
    uris: string[];
    since: string[];
    shown: number;
  }>();
  if (!calls.length && !files.length) return null;
  const why = (e: unknown) => setFailed(String((e as Error)?.message ?? e));
  const decide = (
    ids: string[],
    uris: string[],
    accept: boolean,
    // what the person sees now, or saw when they were asked
    shown = Math.max(0, ...files.map(({ at }) => at)),
    over?: string[],
  ) => {
    setWorking(true);
    setFailed("");
    setAsked(undefined);
    // what became of them comes with the view's next model
    const more = { ...(uris.length ? { shown } : {}), ...(over ? { over } : {}) };
    Promise.resolve(
      session
        ? run(ReviewChanges.id, { id: session, ids, uris, accept, ...more })
        : run(DecideCalls.id, {
            ids,
            ...(uris.length ? { files: { thread, uris, ...more } } : {}),
            accept,
          }),
    )
      .then((done) => {
        const { since } = (done ?? {}) as { since?: string[] };
        if (since) setAsked({ ids, uris, since, shown });
      })
      .catch(why)
      .finally(() => setWorking(false));
  };
  const show = ({ thread, uri }: WaitingFile) => {
    setFailed("");
    Promise.resolve(run(ShowWaitingFile.id, { thread, uri })).catch(why);
  };
  const all = (accept: boolean) =>
    decide(
      calls.map(({ id }) => id),
      files.map(({ uri }) => uri),
      accept,
    );
  const title = count(labels.review, calls.length + files.length);
  const busy = working || !!asked;
  return (
    <section aria-label={title} className="flex flex-col rounded-md border bg-muted/30">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5">
        <span className={cn("flex-1 font-medium text-sm", working && "animate-pulse")}>
          {title}
        </span>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => all(false)}>
          {labels.discardAll}
        </Button>
        <Button size="sm" disabled={busy} onClick={() => all(true)}>
          {labels.acceptAll}
        </Button>
      </div>
      <ul className="max-h-72 overflow-auto">
        {files.map((file) => (
          <DraftFile
            key={file.uri}
            file={file}
            labels={labels}
            disabled={busy}
            decide={(accept) => decide([], [file.uri], accept)}
            show={() => show(file)}
          />
        ))}
        {calls.map((call) => (
          <Call
            key={call.id}
            call={call}
            labels={labels}
            disabled={busy}
            decide={(accept) => decide([call.id], [], accept)}
          />
        ))}
      </ul>
      {asked && (
        <div role="alert" className="flex flex-col items-start gap-2 border-t px-3 py-2 text-sm">
          <p>{labels.reviewSince}</p>
          <ul className="list-disc break-all ps-6">
            {asked.since.map((uri) => (
              <li key={uri}>{shownPath(uri)}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => decide(asked.ids, asked.uris, true, asked.shown, asked.since)}
            >
              {labels.reviewOver}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const rest = asked.uris.filter((uri) => !asked.since.includes(uri));
                if (rest.length || asked.ids.length) decide(asked.ids, rest, true, asked.shown);
                else setAsked(undefined);
              }}
            >
              {labels.reviewLeave}
            </Button>
          </div>
        </div>
      )}
      {failed && (
        <p role="alert" className="px-3 pb-2 text-destructive text-sm">
          {failed}
        </p>
      )}
    </section>
  );
}

/** All that waits for the member's review, chat by chat, and what they decided lately. */
export function Reviews({
  groups,
  lately,
  labels,
  run,
}: {
  groups: ReviewGroup[];
  lately: ReviewedChange[];
  labels: Labels;
  run: ClientContext["run"];
}) {
  const open = (id: string) => void Promise.resolve(run(OpenSession.id, { id })).catch(() => {});
  const chat = (session: string, title: string) =>
    session ? (
      <Button
        size="sm"
        variant="link"
        className="h-auto min-w-0 p-0"
        title={labels.open}
        onClick={() => open(session)}
      >
        <span className="truncate">{title}</span>
      </Button>
    ) : (
      <span className="truncate text-sm">{title}</span>
    );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 py-2">
      {groups.length === 0 && (
        <div className="flex flex-col items-center gap-1 py-6 text-center text-sm">
          <p>{labels.none}</p>
          <p className="text-muted-foreground">{labels.how}</p>
        </div>
      )}
      {groups.map(({ session, thread, title, calls, files }) => (
        <div key={thread} className="flex min-w-0 flex-col gap-1">
          <h3 className="flex min-w-0 font-medium">{chat(session, title)}</h3>
          <Review {...{ session, thread, calls, files, labels, run }} />
        </div>
      ))}
      {lately.length > 0 && (
        <section aria-label={labels.lately} className="flex flex-col gap-1">
          <h3 className="font-medium text-sm">{labels.lately}</h3>
          <ul className="text-sm">
            {lately.map(({ session, chat: name, title, about, accepted, at }, i) => (
              <li
                // the list only grows at its start, and nothing in a row is kept
                key={`${at}-${lately.length - i}`}
                className="flex min-w-0 flex-wrap items-center gap-x-2 border-t py-1"
              >
                <Icon name={accepted ? "check" : "x"} plain />
                <span className="sr-only">{accepted ? labels.accepted : labels.discarded}</span>
                <span className="min-w-0 flex-1 truncate" title={about}>
                  {title ? `${title.replace(/…$/, "")} ` : ""}
                  <span className={title && "text-muted-foreground"}>
                    {title ? about : shownPath(about)}
                  </span>
                </span>
                {name && <span className="flex max-w-40 min-w-0">{chat(session, name)}</span>}
                <time
                  className="shrink-0 text-muted-foreground text-xs"
                  dateTime={new Date(at).toISOString()}
                >
                  {new Date(at).toLocaleString(undefined, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </time>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
