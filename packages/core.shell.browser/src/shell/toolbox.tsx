// The toolbox of a panel, over its view: the tools of the document it shows (tools.tsx), and its own
// controls. There is none over a view without tools. Tools that find no room are in its "…" menu; those of the View menu always have some.

import {
  cn,
  Icon,
  PointMenu,
  ToolbarButton,
  Toolbar as ToolbarRow,
} from "@statewalker/core.ui.view-shadcn";
import { useCallback, useRef, useState } from "react";
import { useFitting } from "./fitting.js";
import { pageTools, titleOfTool, useToolsOf } from "./tools.js";
import { useT } from "./workbench.js";

/** The toolbox of the panel `panelId`: a row of its document's tools, then its own controls;
 * nothing without any. */
export function Toolbox({
  panelId,
  tools = pageTools,
  className,
}: {
  panelId: string;
  tools?: typeof pageTools;
  className?: string;
}) {
  const t = useT();
  const items = useToolsOf(panelId, tools);
  const row = useRef<HTMLDivElement>(null);
  const buttons = (items ?? []).filter((i) => !i.menuOnly);
  // how the document is looked at stays in reach
  const kept = buttons.filter((i) => i.menu === "view");
  const rest = buttons.filter((i) => i.menu !== "view");
  const room = useFitting(
    row,
    rest.map((i) => i.id),
    kept.map((i) => i.id),
  );
  const [more, setMore] = useState<{ x: number; y: number }>();
  const slot = useCallback(
    (el: HTMLElement | null) => tools.setSlot(panelId, el),
    [tools, panelId],
  );
  if (!items) return null;
  const others = rest.slice(room);
  const shown = buttons.filter((i) => !others.includes(i));
  const button = (tool: (typeof buttons)[number], i: number, all: typeof buttons) => {
    const title = titleOfTool(tool, t);
    const apart = i > 0 && all[i - 1]?.group !== tool.group;
    return (
      <ToolbarButton
        key={tool.id}
        data-fit={tool.id}
        size={tool.icon ? "icon" : "sm"}
        className={cn(
          "h-7",
          tool.icon && "w-7 text-muted-foreground",
          apart && "ms-2",
          "aria-pressed:bg-selected aria-pressed:text-primary",
        )}
        title={tool.key ? `${title} (${tool.key})` : title}
        aria-label={title}
        aria-pressed={tool.pressed}
        disabled={tool.enabled === false}
        // the editor keeps the focus, and with it the selection the tool acts on
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => tool.run()}
      >
        {tool.icon ? <Icon name={tool.icon} /> : title}
      </ToolbarButton>
    );
  };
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
    >
      {buttons.length ? (
        <ToolbarRow aria-label={t("tools.label", "Tools")} className="shrink-0 flex-nowrap gap-0.5">
          {shown.filter((tool) => !others.length || !kept.includes(tool)).map(button)}
          {others.length ? (
            <ToolbarButton
              size="icon"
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
          {others.length ? kept.map(button) : null}
        </ToolbarRow>
      ) : null}
      {/* no box of its own: the controls follow the tools on their row and go on from the next
          one's start, where a box beside the tools would stack them and leave a gap around these */}
      <div ref={slot} data-tool-controls className="contents *:shrink-0" />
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
            onSelect: () => tool.run(),
          }))}
          onClose={() => setMore(undefined)}
        />
      ) : null}
    </div>
  );
}
