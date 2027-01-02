// The outside services that a chat's agent may use, over its composer: none at first. The person gives
// a connection here or takes it back, also while a turn runs: it holds from the agent's next call on.

import type { ClientContext } from "@statewalker/core.sdk/client";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import { GiveConnections, type GivenConnection } from "@statewalker/fragment.assistant/api";
import { useState } from "react";

export function Connections({
  thread,
  connections,
  labels,
  run,
}: {
  /** The chat's conversation with the agent; "": the assistant's own. */
  thread: string;
  connections: readonly GivenConnection[];
  labels: Record<string, string>;
  run: ClientContext["run"];
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const choose = async (id: string, give: boolean) => {
    setBusy(true);
    setFailed("");
    try {
      await run(GiveConnections.id, { ...(thread ? { thread } : {}), ids: [id], give });
    } catch (e) {
      setFailed(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const given = connections.filter((c) => c.given).map((c) => c.title);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="text-sm">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 max-w-full px-1 text-muted-foreground"
          title={labels.connections}
        >
          <Icon name="plug" plain />
          <span className="sr-only">{labels.connections}: </span>
          <span className="truncate">{given.join(", ") || labels.noConnections}</span>
          <Icon name={open ? "chevron-down" : "chevron-right"} plain />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex max-h-64 flex-col gap-2 overflow-y-auto px-1 py-2">
        {failed && (
          <p role="alert" className="text-destructive">
            {failed}
          </p>
        )}
        <ul aria-label={labels.connections} className="flex flex-col gap-1">
          {connections.map(({ id, title, about, given }) => (
            <li key={id}>
              <label className="flex items-baseline gap-2">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={given}
                  disabled={busy}
                  onChange={(e) => void choose(id, e.target.checked)}
                />
                <span>{title}</span>
                <span className="min-w-0 truncate text-muted-foreground text-xs">{about}</span>
              </label>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
