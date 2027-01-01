// The queries that were run together, as tabs over the answer that is shown: each with its number and
// its first words, and a sign on one that failed.

import { cn, Icon } from "@statewalker/core.ui.view-shadcn";
import type { KeyboardEvent } from "react";
import type { SqlAnswer } from "../src/api.js";
import type { Say } from "./say.js";

/** A query that was run, and what came of it. */
export interface Ran {
  sql: string;
  answer?: SqlAnswer;
  problem?: string;
}

export function Answers(p: {
  ran: readonly Ran[];
  at: number;
  say: Say;
  /** The id of what shows the answer. */
  panel: string;
  choose(at: number): void;
}) {
  const { ran, at, say } = p;
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = ran.length - 1;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: last }[e.key];
    if (to === undefined || to < 0 || to > last) return;
    e.preventDefault();
    p.choose(to);
    (e.currentTarget.children[to] as HTMLElement | undefined)?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={say("answer.all")}
      className="flex shrink-0 overflow-x-auto border-b text-xs"
      onKeyDown={keys}
    >
      {ran.map(({ sql, problem }, i) => (
        <button
          // the queries of one run stay in their places
          key={i}
          type="button"
          id={`${p.panel}-${i}`}
          role="tab"
          aria-selected={i === at}
          aria-controls={p.panel}
          tabIndex={i === at ? 0 : -1}
          title={sql.slice(0, 1000)}
          className={cn(
            "flex max-w-56 shrink-0 cursor-pointer items-center gap-1 border-b-2 border-transparent px-2 py-1 text-muted-foreground hover:text-foreground",
            i === at && "border-primary text-foreground",
          )}
          onClick={() => p.choose(i)}
        >
          {problem === undefined ? null : (
            <Icon
              name="circle-alert"
              plain
              className="shrink-0 text-destructive"
              aria-label={say("answer.failed")}
            />
          )}
          <span className="tabular-nums">{i + 1}</span>
          <span className="truncate font-mono">{sql.slice(0, 80).replace(/\s+/g, " ")}</span>
        </button>
      ))}
    </div>
  );
}
