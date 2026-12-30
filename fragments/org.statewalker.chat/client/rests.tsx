// What a chat rests on, over its composer: every document, or a collection, without the documents
// unchecked here. The page asks for the collections and their documents, and chooses among them,
// with commands as its member, also while a turn runs: a choice holds from the next message on.

import type { ClientContext } from "@statewalker/core.sdk/client";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import {
  type Collection,
  type CollectionDocument,
  ListCollections,
  ListDocuments,
} from "@statewalker/fragment.collections/api";
import { useEffect, useId, useState } from "react";
import { type Rests as OnThese, RestOn } from "../src/api.js";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

export function Rests({
  session,
  rests,
  labels,
  run,
}: {
  session: string;
  /** None: every document. */
  rests: OnThese | null;
  labels: Record<string, string>;
  run: ClientContext["run"];
}) {
  const [open, setOpen] = useState(false);
  const [collections, setCollections] = useState<Collection[]>();
  const [documents, setDocuments] = useState<CollectionDocument[]>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const group = useId();
  const collection = rests?.collection;
  useEffect(() => {
    if (!open) return;
    let live = true;
    setDocuments(undefined);
    setFailed("");
    const ask = async () => {
      const { collections } = (await run(ListCollections.id, {})) as { collections: Collection[] };
      if (live) setCollections(collections);
      if (!collection) return;
      const { documents } = (await run(ListDocuments.id, { collection })) as {
        documents: CollectionDocument[];
      };
      if (live) setDocuments(documents);
    };
    ask().catch((e) => live && setFailed(messageOf(e)));
    return () => {
      live = false;
    };
  }, [open, collection, run]);
  const choose = async (on: { collection?: string; without?: string[] }) => {
    setBusy(true);
    setFailed("");
    try {
      await run(RestOn.id, { id: session, ...on });
    } catch (e) {
      setFailed(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const without = rests?.without ?? [];
  const choice = (uri: string | undefined, title: string) => (
    <label key={uri ?? ""} className="flex items-center gap-2">
      <input
        type="radio"
        name={group}
        className="accent-primary"
        checked={collection === uri}
        disabled={busy}
        onChange={() => void choose(uri ? { collection: uri } : {})}
      />
      <span className="truncate">{title}</span>
    </label>
  );
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="text-sm">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 max-w-full px-1 text-muted-foreground"
          title={labels.documents}
        >
          <Icon name="library" plain />
          <span className="sr-only">{labels.documents}: </span>
          <span className="truncate">{rests ? rests.title : labels.allDocuments}</span>
          {without.length > 0 && (
            <span>({labels.leftOut?.replace("{count}", String(without.length))})</span>
          )}
          <Icon name={open ? "chevron-down" : "chevron-right"} plain />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex max-h-64 flex-col gap-2 overflow-y-auto px-1 py-2">
        {failed && (
          <p role="alert" className="text-destructive">
            {failed}
          </p>
        )}
        <div role="radiogroup" aria-label={labels.documents} className="flex flex-col gap-1">
          {choice(undefined, labels.allDocuments ?? "")}
          {/* one that is gone is still what the chat rests on, until another is chosen */}
          {rests &&
            collections &&
            !collections.some((c) => c.uri === collection) &&
            choice(collection, rests.title)}
          {collections?.map((c) => choice(c.uri, c.title))}
        </div>
        {collections?.length === 0 && (
          <p className="text-muted-foreground">{labels.noCollections}</p>
        )}
        {documents && (
          <ul className="flex flex-col gap-1 border-t pt-2">
            {documents.map(({ path, state }) => (
              <li key={path}>
                <label className="flex items-baseline gap-2">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={!without.includes(path)}
                    disabled={busy}
                    onChange={(e) =>
                      void choose({
                        ...(collection ? { collection } : {}),
                        without: e.target.checked
                          ? without.filter((other) => other !== path)
                          : [...without, path],
                      })
                    }
                  />
                  <span className="min-w-0 break-all">{path}</span>
                  {(state === "unread" || state === "waiting" || state === "off") && (
                    <span className="text-muted-foreground text-xs">{labels.notRead}</span>
                  )}
                </label>
              </li>
            ))}
            {!documents.length && <li className="text-muted-foreground">{labels.noDocuments}</li>}
          </ul>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
