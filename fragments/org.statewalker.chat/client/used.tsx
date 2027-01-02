// What the agent read for an answer, under it: the files, each opened by a click, and what outside
// services answered. Kept with the chat, so it is there a week later
// (statewalker/statewalker-root#1354).

import type { ClientContext } from "@statewalker/core.sdk/client";
import { openFile } from "@statewalker/core.shell.browser";
import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { type KeptRead, ListReads } from "@statewalker/fragment.assistant/api";
import { useEffect, useId, useState } from "react";

export function Used({
  thread,
  turn,
  count,
  labels,
  run,
}: {
  /** The chat's conversation with the agent; "": the assistant's own. */
  thread: string;
  turn: number;
  count: number;
  labels: Record<string, string>;
  run: ClientContext["run"];
}) {
  const [open, setOpen] = useState(false);
  /** Of the whole chat, not of this answer alone. */
  const [whole, setWhole] = useState(false);
  const [told, setTold] = useState<{ reads: KeptRead[]; more?: true }>();
  const [failed, setFailed] = useState("");
  const list = useId();
  useEffect(() => {
    if (!open) return;
    let here = true;
    setFailed("");
    Promise.resolve(
      run(ListReads.id, { ...(thread ? { thread } : {}), ...(whole ? {} : { turn }) }),
    )
      .then((answer) => here && setTold(answer as { reads: KeptRead[]; more?: true }))
      .catch((e: unknown) => here && setFailed(String((e as Error)?.message ?? e)));
    return () => {
      here = false;
    };
  }, [open, whole, thread, turn, run]);
  return (
    <div className="flex flex-col gap-1 self-stretch px-1 text-sm text-muted-foreground">
      <Button
        size="sm"
        variant="ghost"
        className="-ms-2 self-start"
        aria-expanded={open}
        aria-controls={open ? list : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open ? "chevron-down" : "chevron-right"} plain />
        {labels.used?.replace("{count}", String(count))}
      </Button>
      {open && (
        <div id={list} className="flex flex-col gap-1 ps-3">
          {failed && (
            <p role="alert" className="text-destructive">
              {failed}
            </p>
          )}
          {told?.more && <p className="text-xs">{labels.usedMore}</p>}
          <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            {told?.reads.map((read) => (
              <One
                key={`${read.at}-${read.turn}-${read.uri ?? read.title}-${read.about}`}
                read={read}
              />
            ))}
          </ul>
          {told && (
            <Button
              size="sm"
              variant="link"
              className="h-auto self-start px-0"
              onClick={() => setWhole(!whole)}
            >
              {whole ? labels.usedHere : labels.usedAll}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function One({ read: { at, title, uri, by, about, items = [], wrote } }: { read: KeptRead }) {
  const when = new Date(at).toLocaleString(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <li>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <Icon name={uri ? "file" : wrote ? "send" : "plug"} plain />
        {uri ? (
          <Button
            size="sm"
            variant="link"
            className="h-auto max-w-full justify-start whitespace-normal break-all p-0 text-start"
            onClick={() => void openFile(uri)}
          >
            {title}
          </Button>
        ) : (
          <span className="text-foreground">{title}</span>
        )}
        {about && <span className="break-all text-xs">{about}</span>}
        <time className="text-xs" dateTime={new Date(at).toISOString()} title={by}>
          {when}
        </time>
      </div>
      {items.length > 0 && (
        <ul className="ps-6">
          {items.map(({ title, link }, i) => (
            <li key={`${i}-${title}`}>
              {link ? (
                <a className="underline" href={link} target="_blank" rel="noopener noreferrer">
                  {title}
                </a>
              ) : (
                title
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
