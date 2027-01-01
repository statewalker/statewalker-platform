// The column at the start of the assistant's page (frame.ts): the application's name, what one
// starts with (New chat), the views, the lists the application puts here (the last chats), and at
// the foot every other view, the settings and the person. Folded, it keeps the icons.

import { Button, cn, Icon } from "@statewalker/core.ui.view-shadcn";
import { createContext, type ReactNode, useContext } from "react";
import type { RailButton } from "./rail.js";
import { useT } from "./workbench.js";

const InColumn = createContext(false);
/** Whether the view is drawn in the page's column: it lists its entries alone, as names. */
export const useInColumn = (): boolean => useContext(InColumn);

/** What the column holds. */
export interface ColumnProps {
  /** What it is called to a screen reader. */
  label: string;
  /** The application's name (`BrandMark`). */
  brand?: ReactNode;
  /** The menu's button and the bell. */
  tools?: ReactNode;
  start: readonly RailButton[];
  views: readonly RailButton[];
  foot: readonly RailButton[];
  person?: { name: string; onClick(): void } | undefined;
  /** The lists of the application, open only. */
  children?: ReactNode;
}

const Row = ({ button, folded }: { button: RailButton; folded: boolean }) => (
  <button
    type="button"
    data-rail={button.id}
    title={folded ? button.title : undefined}
    aria-label={folded ? button.title : undefined}
    aria-pressed={button.pressed}
    className={cn(
      "flex h-8.5 shrink-0 items-center gap-2.5 rounded-row text-start text-sm outline-none",
      "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
      folded ? "w-9 justify-center" : "w-full px-2.5",
      button.pressed && "bg-selected hover:bg-selected",
    )}
    onClick={button.onClick}
    onContextMenu={(e) => {
      if (!button.onMenu) return;
      e.preventDefault();
      const { left, bottom } = e.currentTarget.getBoundingClientRect();
      // the menu key's own event gives no point to open at
      button.onMenu(
        e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: left, y: bottom },
      );
    }}
  >
    <Icon name={button.icon} plain className="size-4.5 text-muted-foreground" />
    {folded ? null : (
      <span className="min-w-0 truncate" dir="auto">
        {button.title}
      </span>
    )}
  </button>
);

/** The rows of the column, under its head: `folded`, the icons alone. */
export function ColumnRows({
  start,
  views,
  foot,
  person,
  children,
  folded = false,
}: Omit<ColumnProps, "label" | "brand" | "tools"> & { folded?: boolean }) {
  const rows = (buttons: readonly RailButton[]) =>
    buttons.map((button) => <Row key={button.id} button={button} folded={folded} />);
  return (
    <>
      <div className={cn("flex shrink-0 flex-col gap-0.5", folded && "items-center")}>
        {rows(start)}
        {rows(views)}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
        {folded ? null : <InColumn.Provider value={true}>{children}</InColumn.Provider>}
      </div>
      <div className={cn("flex shrink-0 flex-col gap-0.5", folded && "items-center")}>
        {rows(foot)}
        {person ? (
          <button
            type="button"
            data-person
            title={folded ? person.name : undefined}
            aria-label={folded ? person.name : undefined}
            className={cn(
              "flex h-10 shrink-0 items-center gap-2.5 rounded-row text-start text-sm outline-none",
              "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              folded ? "w-9 justify-center" : "w-full px-1.5",
            )}
            onClick={person.onClick}
          >
            <span
              aria-hidden
              className="flex size-6.5 shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground text-xs"
            >
              {[...person.name][0]?.toUpperCase()}
            </span>
            {folded ? null : (
              <span className="min-w-0 truncate" dir="auto">
                {person.name}
              </span>
            )}
          </button>
        ) : null}
      </div>
    </>
  );
}

/** The column beside the page. */
export function NamesColumn({
  label,
  brand,
  tools,
  open,
  toggle,
  ...rows
}: ColumnProps & { open: boolean; toggle(): void }) {
  const t = useT();
  const name = open ? t("column.fold", "Fold the Column") : t("column.unfold", "Unfold the Column");
  const fold = (
    <Button
      variant="ghost"
      size="icon"
      className="size-8 text-muted-foreground"
      aria-label={name}
      aria-expanded={open}
      title={name}
      onClick={toggle}
    >
      <Icon name="panel-left" plain className="rtl:-scale-x-100" />
    </Button>
  );
  return (
    <nav
      aria-label={label}
      data-column={open ? "open" : "folded"}
      className={cn(
        "sw-bar flex shrink-0 flex-col gap-2 border-e py-2",
        open ? "w-64 px-2" : "w-12 items-center",
      )}
    >
      <div className={cn("flex shrink-0 items-center", open ? "ps-2.5" : "flex-col gap-1")}>
        {open ? <div className="min-w-0 flex-1 truncate">{brand}</div> : fold}
        {tools}
        {open ? fold : null}
      </div>
      <ColumnRows {...rows} folded={!open} />
    </nav>
  );
}
