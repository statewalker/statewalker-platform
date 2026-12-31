// What the session's agent wants to change, waiting for its member's review
// (statewalker/statewalker-root#1241): a list above the message field, each change with what it would
// do, accepted or discarded one at a time or all together.

import { shownPath } from "@statewalker/core.sdk";
import type { ClientContext } from "@statewalker/core.sdk/client";
import { Button, cn, Icon } from "@statewalker/core.ui.view-shadcn";
import { DecideCalls, type WaitingCall } from "@statewalker/fragment.assistant/api";
import { useState } from "react";

type Labels = Record<string, string>;

/** The most of a change's text that is shown (characters). */
const SHOWN = 20_000;

const count = (label: string | undefined, n: number) => label?.replace("{count}", String(n));

/** What a change is about, in a few words: its first argument, a file by its path. */
const subject = ({ about }: WaitingCall): string => {
  const first = (about.split("\n")[0] ?? "").replace(/^[^:]*: /, "");
  return first.startsWith("resource://") ? shownPath(first) : first;
};

/** One change: its command and first words, unfolded what it would do. */
function Change({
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
  const named = `${title} ${subject(call)}`.trim();
  return (
    <li className="flex flex-col gap-1 border-t px-2 py-1">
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
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={disabled}
          aria-label={`${labels.accept}: ${named}`}
          title={labels.accept}
          onClick={() => decide(true)}
        >
          <Icon name="check" plain />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={disabled}
          aria-label={`${labels.discard}: ${named}`}
          title={labels.discard}
          onClick={() => decide(false)}
        >
          <Icon name="x" plain />
        </Button>
      </div>
      {call.failed !== undefined && (
        <p role="alert" className="ps-7 text-destructive text-sm">
          {call.failed || labels.started}
        </p>
      )}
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

export function Review({
  calls,
  labels,
  run,
}: {
  calls: WaitingCall[];
  labels: Labels;
  run: ClientContext["run"];
}) {
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState("");
  if (!calls.length) return null;
  const decide = (ids: string[], accept: boolean) => {
    setWorking(true);
    setFailed("");
    // what became of them comes with the view's next model
    Promise.resolve(run(DecideCalls.id, { ids, accept }))
      .catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)))
      .finally(() => setWorking(false));
  };
  const all = calls.map(({ id }) => id);
  const title = count(labels.review, calls.length);
  return (
    <section aria-label={title} className="flex flex-col rounded-md border bg-muted/30">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5">
        <span className={cn("flex-1 font-medium text-sm", working && "animate-pulse")}>
          {title}
        </span>
        <Button size="sm" variant="outline" disabled={working} onClick={() => decide(all, false)}>
          {labels.discardAll}
        </Button>
        <Button size="sm" disabled={working} onClick={() => decide(all, true)}>
          {labels.acceptAll}
        </Button>
      </div>
      <ul className="max-h-72 overflow-auto">
        {calls.map((call) => (
          <Change
            key={call.id}
            call={call}
            labels={labels}
            disabled={working}
            decide={(accept) => decide([call.id], accept)}
          />
        ))}
      </ul>
      {failed && (
        <p role="alert" className="px-3 pb-2 text-destructive text-sm">
          {failed}
        </p>
      )}
    </section>
  );
}
