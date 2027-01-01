// The toolbox of a panel, over its view: the tools of the document it shows (tools.tsx), and its own
// controls. There is none over a view without tools. Tools that find no room are in its "…" menu:
// those of the View menu last, and a number or a text, which a menu can't show, never. A group of
// them can be pulled out, to stand over the document (palettes-view.tsx).

import type { EditorTool } from "@statewalker/core.sdk/client";
import {
  cn,
  Icon,
  PointMenu,
  ToolbarButton,
  Toolbar as ToolbarRow,
  ToolbarSelect,
} from "@statewalker/core.ui.view-shadcn";
import { useCallback, useRef, useState } from "react";
import { useFitting } from "./fitting.js";
import { groupOf } from "./palettes.js";
import { inBar, usePalettes, usePullOut } from "./palettes-view.js";
import { SelectionTools } from "./selection-tools.js";
import { ColorValue } from "./tool-color.js";
import { NumberValue } from "./tool-number.js";
import { choicesOf, pageTools, titleOfTool, useToolsOf } from "./tools.js";
import { useT } from "./workbench.js";

/** The toolbox of the panel `panelId`: a row of its document's tools, then its own controls;
 * nothing without any. */
export function Toolbox({
  panelId,
  tools = pageTools,
  fixed,
  className,
}: {
  panelId: string;
  /** No group of it stands over the document: a phone has no room for that. */
  fixed?: boolean;
  tools?: typeof pageTools;
  className?: string;
}) {
  const t = useT();
  const items = useToolsOf(panelId, tools);
  const row = useRef<HTMLDivElement>(null);
  const { places } = usePalettes(panelId);
  const buttons = (items ?? []).filter(
    (i) => inBar(i) && !i.inHand && (fixed || !places[groupOf(i)]),
  );
  const { menu, ...pull } = usePullOut(panelId, buttons);
  // how the document is looked at stays in reach
  const kept = buttons.filter((i) => i.menu === "view");
  const rest = buttons.filter((i) => i.menu !== "view");
  // what goes last comes first here
  const told = buttons.filter((i) => i.value && i.value.type !== "choice");
  const viewed = kept.filter((i) => !told.includes(i));
  const going = [
    ...viewed.filter((i) => i.value),
    ...viewed.filter((i) => !i.value),
    ...rest.filter((i) => !told.includes(i)),
  ];
  const room = useFitting(
    row,
    going.map((i) => i.id),
    told.map((i) => i.id),
  );
  const [more, setMore] = useState<{ x: number; y: number }>();
  const slot = useCallback(
    (el: HTMLElement | null) => tools.setSlot(panelId, el),
    [tools, panelId],
  );
  if (!items) return null;
  const gone = new Set(going.slice(room));
  // the arrows beside a page's number go together: one alone is half a tool
  const half = new Set(kept.filter((i) => gone.has(i) && !i.value).map((i) => i.group));
  const around = new Set(kept.filter((i) => i.value && half.has(i.group)).map((i) => i.group));
  for (const i of kept) if (!i.value && around.has(i.group)) gone.add(i);
  const others = buttons.filter((i) => gone.has(i));
  const shown = buttons.filter((i) => !others.includes(i));
  const button = (tool: EditorTool, i: number, all: readonly EditorTool[]) => (
    <ToolItem key={tool.id} tool={tool} apart={i > 0 && all[i - 1]?.group !== tool.group} />
  );
  return (
    <div
      ref={row}
      data-toolbox={panelId}
      className={cn(
        "flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-background px-2 py-0.5",
        // only controls it has not drawn: no empty row
        !buttons.length && "has-[>[data-tool-controls]:empty]:hidden",
        className,
      )}
      {...(fixed ? {} : pull)}
    >
      {menu}
      {buttons.length ? (
        <ToolbarRow aria-label={t("tools.label", "Tools")} className="shrink-0 flex-nowrap gap-0.5">
          {(others.length ? shown.filter((tool) => !kept.includes(tool)) : shown).map(button)}
          {others.length ? (
            <ToolbarButton
              size="icon"
              data-fit-more
              className="size-7 text-muted-foreground"
              title={t("tools.more", "More Tools")}
              aria-label={t("tools.more", "More Tools")}
              aria-haspopup="menu"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                const { left, bottom } = e.currentTarget.getBoundingClientRect();
                setMore({ x: left, y: bottom + 4 });
              }}
            >
              <Icon name="ellipsis" />
            </ToolbarButton>
          ) : null}
          {others.length ? shown.filter((tool) => kept.includes(tool)).map(button) : null}
        </ToolbarRow>
      ) : null}
      {/* no box of its own: the controls follow the tools on their row and go on from the next
          one's start, where a box beside the tools would stack them and leave a gap around these */}
      <div ref={slot} data-tool-controls className="contents *:shrink-0" />
      <SelectionTools panelId={panelId} tools={tools} {...(fixed ? { fixed } : {})} />
      {more ? (
        <PointMenu
          label={t("tools.more", "More Tools")}
          at={more}
          items={others.map((tool, i) => ({
            label: titleOfTool(tool, t),
            ...(tool.icon ? { icon: tool.icon } : {}),
            ...(tool.pressed ? { hint: "✓" } : tool.key ? { hint: tool.key } : {}),
            separator: i > 0 && others[i - 1]?.group !== tool.group,
            disabled: tool.enabled === false,
            items: choicesOf(tool)?.map(({ checked, ...choice }) => ({
              ...choice,
              ...(checked ? { hint: "✓" } : {}),
            })),
            onSelect: () => tool.run?.(),
          }))}
          onClose={() => setMore(undefined)}
        />
      ) : null}
    </div>
  );
}

/** A tool as it stands in a row: its button, or the field of its value. `done` hears that it was
 * used. */
export function ToolItem({
  tool,
  apart,
  down,
  done,
}: {
  tool: EditorTool;
  apart?: boolean;
  /** In a column. */
  down?: boolean;
  done?(tool: EditorTool): void;
}) {
  const t = useT();
  const title = titleOfTool(tool, t);
  const { value } = tool;
  const gap = apart && (down ? "mt-2" : "ms-2");
  if (value)
    return (
      <span data-fit={tool.id} className={cn("flex shrink-0 items-center", gap)}>
        {value.type === "choice" ? (
          <ToolbarSelect
            aria-label={title}
            title={title}
            className="h-7 w-auto max-w-36 py-0 text-sm"
            value={value.is}
            disabled={tool.enabled === false}
            onChange={(e) => {
              value.set(e.target.value);
              done?.(tool);
            }}
          >
            {value.choices.some((c) => c.id === value.is) ? null : <option value={value.is} />}
            {value.choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </ToolbarSelect>
        ) : value.type === "number" ? (
          <NumberValue title={title} value={value} enabled={tool.enabled !== false} />
        ) : value.type === "color" ? (
          <ColorValue title={title} value={value} enabled={tool.enabled !== false} />
        ) : (
          // `title` is what it is about: what it says is read by itself
          <span role="status" className="px-1 text-xs text-muted-foreground" title={title}>
            {value.is}
          </span>
        )}
      </span>
    );
  return (
    <ToolbarButton
      data-fit={tool.id}
      size={tool.icon ? "icon" : "sm"}
      className={cn(
        "h-7",
        tool.icon && "w-7 text-muted-foreground",
        gap,
        "aria-pressed:bg-selected aria-pressed:text-primary",
      )}
      title={tool.key ? `${title} (${tool.key})` : title}
      aria-label={title}
      aria-pressed={tool.pressed}
      disabled={tool.enabled === false}
      // the editor keeps the focus, and with it the selection the tool acts on
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        tool.run?.();
        done?.(tool);
      }}
    >
      {tool.icon ? <Icon name={tool.icon} /> : title}
    </ToolbarButton>
  );
}
