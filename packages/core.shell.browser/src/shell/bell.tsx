// The bell in the header: how many notices came since the list was last opened, and the list. A
// menu of the kit, so that the keyboard, Escape and the page's direction work as in every menu.

import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import { Fragment, useContext, useMemo, useState, useSyncExternalStore } from "react";
import { linesOf, type Notices } from "./notices.js";
import { PageTexts, useT } from "./workbench.js";

const LEVEL: Record<string, { icon: string; tone: string }> = {
  error: { icon: "circle-x", tone: "text-destructive" },
  warning: { icon: "alert", tone: "text-amber-600 dark:text-amber-500" },
  success: { icon: "check", tone: "text-emerald-600 dark:text-emerald-500" },
  info: { icon: "info", tone: "text-muted-foreground" },
};

/** "2 hours ago", in the page's language. */
export function ago(at: number, now: number, locale: string): string {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const minutes = Math.round((at - now) / 60_000);
  if (minutes > -1) return format.format(0, "second");
  if (minutes > -60) return format.format(minutes, "minute");
  if (minutes > -24 * 60) return format.format(Math.round(minutes / 60), "hour");
  return format.format(Math.round(minutes / (24 * 60)), "day");
}

export function Bell({ notices, className }: { notices: Notices; className?: string }) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const all = useSyncExternalStore(notices.subscribe, notices.getSnapshot);
  // what was said again is one line, new when its last time is
  const list = useMemo(() => linesOf(all), [all]);
  // those that were new as the list opened stay marked while it is open
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const unread = list.filter((n) => !n.read);
  const count = unread.length > 9 ? "9+" : String(unread.length);
  const name = t("notifications", "Notifications");
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        setFresh(new Set(open ? unread.map((n) => n.key) : []));
        if (open) notices.markRead();
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className={cn("relative size-8", className)}
          aria-label={
            unread.length ? `${name}, ${t("notices.new", "{count} new", { count })}` : name
          }
        >
          <Icon name="bell" plain />
          {unread.length ? (
            <span
              aria-hidden
              data-testid="notices-unread"
              className="absolute -end-0.5 -top-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 text-primary-foreground"
            >
              {count}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-[70vh] w-96 max-w-[calc(100vw-1rem)] overflow-y-auto"
      >
        <DropdownMenuLabel>{name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {list.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            <p>{t("notices.none", "Nothing new.")}</p>
            <p className="text-xs">
              {t(
                "notices.none.hint",
                "Notices of the last 30 days show here, in this browser only.",
              )}
            </p>
          </div>
        ) : (
          list.map((n) => {
            const { icon, tone } = LEVEL[n.level] ?? (LEVEL.info as (typeof LEVEL)[string]);
            return (
              <Fragment key={n.key}>
                <DropdownMenuItem
                  data-notice={n.level}
                  className={cn("items-start gap-3", fresh.has(n.key) && "bg-accent/50")}
                  // a line to read: it stays open
                  onSelect={(e) => e.preventDefault()}
                >
                  <Icon name={icon} plain className={cn("mt-0.5 size-4 shrink-0", tone)} />
                  <span className="min-w-0 flex-1">
                    <span
                      dir="auto"
                      className={cn("block break-words", fresh.has(n.key) && "font-medium")}
                    >
                      {n.message}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {ago(n.at, Date.now(), locale)}
                      {n.times > 1
                        ? ` · ${t("notices.times", "{count} times", { count: String(n.times) })}`
                        : ""}
                    </span>
                  </span>
                </DropdownMenuItem>
                {notices.actions(n.key).map((action) => (
                  <DropdownMenuItem
                    key={action.label}
                    className="ps-10 font-medium"
                    onSelect={action.run}
                  >
                    {action.label}
                  </DropdownMenuItem>
                ))}
              </Fragment>
            );
          })
        )}
        {list.length ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => notices.clear()}>
              {t("notices.clear", "Clear the list")}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
