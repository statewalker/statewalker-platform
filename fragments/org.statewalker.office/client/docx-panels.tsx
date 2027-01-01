// What DOCX Editor (docx.tsx) asks in the page's own way: the page setup, and the words to find.

import type { Editor } from "@docx-editor.dev/core/contracts/editor";
import { useDocumentSearch } from "@docx-editor.dev/react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
} from "@statewalker/core.ui.view-shadcn";
import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { Translate } from "./frame.js";

/** Word measures in twentieths of a point. */
const CM = 1440 / 2.54;
const cm = (twips: number) => String(Math.round((twips / CM) * 100) / 100);
/** Papers, upright: their width and height. */
const PAPERS: Readonly<Record<string, readonly [number, number]>> = {
  A3: [16838, 23811],
  A4: [11906, 16838],
  A5: [8391, 11906],
  Letter: [12240, 15840],
  Legal: [12240, 20160],
};
const SIDES = ["top", "bottom", "left", "right"] as const;

export function PageSetupDialog(p: { t: Translate; editor: Editor; onClose(): void }) {
  const { t, editor } = p;
  const [was] = useState(() => editor.getPageSetup());
  const upright = was ? [was.pageWidthTwips, was.pageHeightTwips].sort((a, b) => a - b) : [0, 0];
  const [paper, setPaper] = useState(
    () =>
      Object.keys(PAPERS).find((name) =>
        PAPERS[name]?.every((side, i) => Math.abs(side - (upright[i] ?? 0)) < 30),
      ) ?? "",
  );
  const [landscape, setLandscape] = useState(was?.orientation === "landscape");
  const [margins, setMargins] = useState<Record<string, string>>(() =>
    Object.fromEntries(SIDES.map((side) => [side, cm(was?.marginsTwips[side] ?? 0)])),
  );
  if (!was) return null;
  const apply = () => {
    const [short = 0, long = 0] = PAPERS[paper] ?? upright;
    const margin = (side: (typeof SIDES)[number]) => {
      const typed = Number.parseFloat((margins[side] ?? "").replace(",", "."));
      // as it was, to the twentieth of a point, unless another one was typed
      return Number.isNaN(typed) || margins[side] === cm(was.marginsTwips[side])
        ? was.marginsTwips[side]
        : Math.round(Math.max(0, typed) * CM);
    };
    editor.exec({
      type: "setPageSetup",
      pageWidth: landscape ? long : short,
      pageHeight: landscape ? short : long,
      orientation: landscape ? "landscape" : "portrait",
      marginTop: margin("top"),
      marginBottom: margin("bottom"),
      marginLeft: margin("left"),
      marginRight: margin("right"),
      scope: "document",
    });
    p.onClose();
  };
  const select = "h-9 w-full";
  return (
    <Dialog open onOpenChange={(open) => !open && p.onClose()}>
      <DialogContent aria-describedby={undefined}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("edit.pageSetup").replace("…", "")}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            {/* biome-ignore lint/a11y/noLabelWithoutControl: the control is inside */}
            <label className="flex flex-col gap-1">
              {t("page.size")}
              <NativeSelect
                className={select}
                value={paper}
                onChange={(e) => setPaper(e.target.value)}
              >
                {PAPERS[paper] ? null : (
                  <option value="">
                    {t("page.custom").replace("{size}", `${upright.map(cm).join(" × ")} cm`)}
                  </option>
                )}
                {Object.keys(PAPERS).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </NativeSelect>
            </label>
            {/* biome-ignore lint/a11y/noLabelWithoutControl: the control is inside */}
            <label className="flex flex-col gap-1">
              {t("page.orientation")}
              <NativeSelect
                className={select}
                value={landscape ? "landscape" : "portrait"}
                onChange={(e) => setLandscape(e.target.value === "landscape")}
              >
                <option value="portrait">{t("page.portrait")}</option>
                <option value="landscape">{t("page.landscape")}</option>
              </NativeSelect>
            </label>
            {SIDES.map((side) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: the control is inside
              <label key={side} className="flex flex-col gap-1">
                {t(`page.${side}`)}
                <Input
                  inputMode="decimal"
                  value={margins[side]}
                  onChange={(e) => setMargins({ ...margins, [side]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={p.onClose}>
              {t("edit.cancel")}
            </Button>
            <Button type="submit">{t("edit.apply")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Words to find, and what to put in their place: a row above the document, never over it. */
export function FindBar(p: { t: Translate; replaces: boolean; onClose(): void }) {
  const { t } = p;
  const search = useDocumentSearch();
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
            ? `${Math.max(0, activeIndex) + 1} / ${matches.length}${search.truncated ? "+" : ""}`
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
