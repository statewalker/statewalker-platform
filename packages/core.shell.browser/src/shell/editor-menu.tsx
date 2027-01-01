// The menu of a text under the pointer: what its editor offers for the name there (`EditorTool.context`:
// go to its definition, rename it), then the clipboard. An editor that offers nothing leaves the
// browser's own menu, as Shift with the click does.

import { PointMenu, type PointMenuEntry } from "@statewalker/core.ui.view-shadcn";
import { type MouseEvent, type ReactNode, useState } from "react";
import { typing } from "./keys.js";
import { pageTools, titleOfTool } from "./tools.js";
import { textEntries, useT } from "./workbench.js";

/** The menu of the panel `panelId`, and what its element hears to open it. */
export function useEditorMenu(panelId: string): {
  menu: ReactNode;
  onContextMenu(e: MouseEvent): void;
} {
  const t = useT();
  const [open, setOpen] = useState<{ x: number; y: number; text: HTMLElement }>();
  const items = (text: HTMLElement): PointMenuEntry[] => [
    ...(pageTools.of(panelId) ?? [])
      .filter((tool) => tool.context)
      .map((tool) => ({
        label: titleOfTool(tool, t),
        ...(tool.icon ? { icon: tool.icon } : {}),
        ...(tool.key ? { hint: tool.key } : {}),
        disabled: tool.enabled === false,
        onSelect: () => tool.run?.(),
      })),
    ...textEntries(text, t).map(({ group: _, ...entry }, i) => ({ ...entry, separator: i === 0 })),
  ];
  return {
    onContextMenu(e) {
      if (e.shiftKey || !pageTools.of(panelId)?.some((tool) => tool.context)) return;
      const text = (e.target as Element).closest<HTMLElement>("[contenteditable]");
      if (!typing(text) || !text) return;
      e.preventDefault();
      setOpen({ x: e.clientX, y: e.clientY, text });
    },
    menu: open ? (
      <PointMenu
        label={t("menu.context", "Context menu")}
        at={open}
        items={items(open.text)}
        onClose={() => {
          setOpen(undefined);
          open.text.focus({ preventScroll: true });
        }}
      />
    ) : null,
  };
}
