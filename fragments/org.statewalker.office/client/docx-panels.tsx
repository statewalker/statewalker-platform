// What DOCX Editor (docx.tsx) asks in the page's own way: the page setup.

import type { Editor } from "@docx-editor.dev/core/contracts/editor";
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
import { useState } from "react";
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
const MARGIN = {
  top: "marginTop",
  bottom: "marginBottom",
  left: "marginLeft",
  right: "marginRight",
} as const;
/** Whether some pages lie and others stand. */
const sidewaysMixed = (editor: Editor) =>
  new Set(editor.getPageGeometry().map(({ box }) => box.width > box.height)).size > 1;

export function PageSetupDialog(p: { t: Translate; editor: Editor; onClose(): void }) {
  const { t, editor } = p;
  const [was] = useState(() => editor.getPageSetup());
  const upright = was ? [was.pageWidthTwips, was.pageHeightTwips].sort((a, b) => a - b) : [0, 0];
  const before =
    Object.keys(PAPERS).find((name) =>
      PAPERS[name]?.every((side, i) => Math.abs(side - (upright[i] ?? 0)) < 30),
    ) ?? "";
  const [paper, setPaper] = useState(before);
  const [landscape, setLandscape] = useState(was?.orientation === "landscape");
  const [margins, setMargins] = useState<Record<string, string>>(() =>
    Object.fromEntries(SIDES.map((side) => [side, cm(was?.marginsTwips[side] ?? 0)])),
  );
  if (!was) return null;
  /** Only what was changed: a document's sections may have papers and margins of their own. */
  const apply = () => {
    const turned = landscape !== (was.orientation === "landscape");
    const sides = PAPERS[paper];
    if (sides && paper !== before) {
      const [short, long] = sides;
      editor.exec({
        type: "setPageSetup",
        pageWidth: landscape ? long : short,
        pageHeight: landscape ? short : long,
        // pages that lie among upright ones stay as they are: the paper is for the section at the cursor
        scope: !turned && sidewaysMixed(editor) ? "section" : "document",
        ...(turned ? { orientation: landscape ? "landscape" : "portrait" } : {}),
      });
    } else if (turned)
      // without a size each section turns its own paper
      editor.exec({
        type: "setPageSetup",
        orientation: landscape ? "landscape" : "portrait",
        scope: "document",
      });
    const typed = SIDES.flatMap((side) => {
      const value = Number.parseFloat((margins[side] ?? "").replace(",", "."));
      return Number.isNaN(value) || margins[side] === cm(was.marginsTwips[side])
        ? []
        : [[MARGIN[side], Math.round(Math.max(0, value) * CM)]];
    });
    if (typed.length)
      editor.exec({ type: "setPageSetup", ...Object.fromEntries(typed), scope: "document" });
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
