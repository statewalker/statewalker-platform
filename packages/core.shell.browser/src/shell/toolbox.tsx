// The toolbox under the menu bar: the tools of the document worked in (tools.tsx), and its own
// controls. There is none without such a document.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { cn, Icon, ToolbarButton, Toolbar as ToolbarRow } from "@statewalker/core.ui.view-shadcn";
import { pageTools, useTools } from "./tools.js";
import { useT } from "./workbench.js";

/** A tool's title in the page's language. */
const titleOfTool = (tool: EditorTool, t: ReturnType<typeof useT>) =>
  typeof tool.label === "string" ? tool.label : t(tool.label[0], tool.label[1]);

/** The toolbox: a row of the active document's tools, then its own controls; nothing without one. */
export function Toolbox({ tools = pageTools }) {
  const t = useT();
  const items = useTools(tools);
  if (!items) return null;
  const buttons = items.filter((i) => !i.menuOnly);
  return (
    <div
      data-toolbox
      className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-background px-3 py-1 max-md:flex-nowrap max-md:overflow-x-auto"
    >
      {buttons.length ? (
        <ToolbarRow aria-label={t("tools.label", "Tools")} className="shrink-0 flex-nowrap gap-0.5">
          {buttons.map((tool, i) => {
            const title = titleOfTool(tool, t);
            const apart = i > 0 && buttons[i - 1]?.group !== tool.group;
            return (
              <ToolbarButton
                key={tool.id}
                size={tool.icon ? "icon" : "sm"}
                className={cn(tool.icon && "size-8", apart && "ms-2", "aria-pressed:bg-accent")}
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
          })}
        </ToolbarRow>
      ) : null}
      {/* no box of its own: the controls follow the tools on their row and go on from the next
          one's start, where a box beside the tools would stack them and leave a gap around these */}
      <div ref={tools.setSlot} data-tool-controls className="contents *:shrink-0" />
    </div>
  );
}
