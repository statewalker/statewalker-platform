// Find in the text: a field in the toolbox, how many there are, and the way from one to another.

import { useSearch } from "@embedpdf/plugin-search/react";
import { Button, Input } from "@statewalker/core.ui.view-shadcn";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Place } from "./targets.js";
import type { T } from "./viewer.js";

/** How long typing must pause before the text is searched (ms). */
const PAUSE = 300;

export function FindBar(p: {
  t: T;
  documentId: string;
  onGo(place: Place): void;
  onClose(): void;
}) {
  const { t, onGo } = p;
  const { state, provides: search } = useSearch(p.documentId);
  const [typed, setTyped] = useState("");
  /** The text whose matches are shown. */
  const [found, setFound] = useState("");
  const engine = useRef(search);
  engine.current = search;
  const query = typed.trim();

  useEffect(() => {
    if (!query) {
      engine.current?.stopSearch();
      setFound("");
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      engine.current?.startSearch();
      engine.current?.searchAllPages(query).wait(
        ({ results: [first] }) => {
          if (!live) return;
          setFound(query);
          if (first) onGo(placeOf(first));
        },
        () => live && setFound(query),
      );
    }, PAUSE);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, onGo]);
  useEffect(() => () => engine.current?.stopSearch(), []);

  const move = (by: 1 | -1) => {
    if (!search || !state.total) return;
    const at = state.results[by === 1 ? search.nextResult() : search.previousResult()];
    if (at) onGo(placeOf(at));
  };
  const settled = query && found === query;
  return (
    <search className="flex items-center gap-1">
      <Input
        autoFocus
        aria-label={t("viewer.find")}
        placeholder={t("viewer.find")}
        className="h-7 w-44"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") move(e.shiftKey ? -1 : 1);
          else if (e.key === "Escape") p.onClose();
          else return;
          e.preventDefault();
        }}
      />
      <span
        role="status"
        className="min-w-12 text-center text-xs text-muted-foreground tabular-nums"
      >
        {!settled
          ? null
          : state.total
            ? `${state.activeResultIndex + 1} / ${state.total}`
            : t("viewer.notFound")}
      </span>
      {([-1, 1] as const).map((by) => {
        const label = t(by === 1 ? "viewer.findNext" : "viewer.findPrevious");
        return (
          <Button
            key={by}
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            title={label}
            disabled={!settled || !state.total}
            onClick={() => move(by)}
          >
            {by === 1 ? <ChevronDownIcon /> : <ChevronUpIcon />}
          </Button>
        );
      })}
    </search>
  );
}

const placeOf = ({ pageIndex, rects: [rect] }: Found): Place => ({
  page: pageIndex + 1,
  // a little above it
  y: Math.max(0, (rect?.origin.y ?? 0) - 48),
});
type Found = ReturnType<typeof useSearch>["state"]["results"][number];
