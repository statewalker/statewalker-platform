// The words to find in a document or a presentation, and what to put in their place.

import { Button, Input } from "@statewalker/core.ui.view-shadcn";
import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { Translate } from "./frame.js";

/** The search of an engine. */
export interface Search {
  query: string;
  setQuery(query: string): void;
  matches: { length: number };
  /** More were there than it lists. */
  truncated?: boolean;
  isPending?: boolean;
  activeIndex: number;
  next(): unknown;
  previous(): unknown;
  clear(): void;
  replace(other: string): unknown;
  replaceAll(other: string): unknown;
}

/** Words to find, and what to put in their place: a row above the document, never over it. */
export function FindBar(p: { t: Translate; search: Search; replaces: boolean; onClose(): void }) {
  const { t, search } = p;
  const [other, setOther] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const { matches, activeIndex, query } = search;
  const close = () => {
    search.clear();
    p.onClose();
  };
  const keys = (enter: (back: boolean) => void) => (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
    else if (e.key === "Enter") enter(e.shiftKey);
    else return;
    e.preventDefault();
  };
  const button = (label: string, icon: typeof XIcon, run: () => void, enabled = true) => {
    const Icon = icon;
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        title={label}
        disabled={!enabled}
        onClick={run}
      >
        <Icon />
      </Button>
    );
  };
  return (
    <search className="flex flex-wrap items-center gap-1 border-b bg-background p-1 text-sm">
      <Input
        ref={field}
        className="h-7 w-44"
        aria-label={t("find.text")}
        placeholder={t("find.text")}
        value={query}
        onChange={(e) => search.setQuery(e.target.value)}
        onKeyDown={keys((back) => (back ? search.previous() : search.next()))}
      />
      <span role="status" className="min-w-12 text-center text-muted-foreground tabular-nums">
        {!query
          ? ""
          : matches.length
            ? `${activeIndex + 1} / ${matches.length}${search.truncated ? "+" : ""}`
            : search.isPending
              ? "…"
              : t("find.none")}
      </span>
      {button(t("find.previous"), ChevronUpIcon, search.previous, matches.length > 0)}
      {button(t("find.next"), ChevronDownIcon, search.next, matches.length > 0)}
      {p.replaces ? (
        <>
          <Input
            className="h-7 w-44"
            aria-label={t("find.with")}
            placeholder={t("find.with")}
            value={other}
            onChange={(e) => setOther(e.target.value)}
            onKeyDown={keys(() => search.replace(other))}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={!matches.length}
            onClick={() => search.replace(other)}
          >
            {t("find.replace")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!matches.length}
            onClick={() => search.replaceAll(other)}
          >
            {t("find.all")}
          </Button>
        </>
      ) : null}
      <span className="ms-auto">{button(t("sheet.close"), XIcon, close)}</span>
    </search>
  );
}
