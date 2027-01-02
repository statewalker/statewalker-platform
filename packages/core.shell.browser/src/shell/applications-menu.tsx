// The person's applications (statewalker-root#1360): which one the page shows, the others to switch
// to, a new one, and its name for who owns it. In the header beside the brand, and under it in the
// assistant's column. Nothing where the host keeps no list.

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
import { useContext, useEffect, useState } from "react";
import type {
  ApplicationName,
  ListedApplication,
  MyApplications,
  OtherApplications,
} from "../connection/index.js";
import {
  AddedApplications,
  DeleteApplication,
  DeletedApplications,
  LeaveApplication,
  RenameApplication,
  said,
} from "./applications-dialogs.js";
import { ago } from "./bell.js";
import { PageTexts, useT } from "./workbench.js";

/** What the menu does (connection/applications.ts). */
export interface ApplicationsOfPage {
  /** The one the page shows. */
  current: ApplicationName;
  list(): Promise<MyApplications>;
  open(application: ListedApplication): Promise<void>;
  /** Those that run on the other side: in this browser, or on the page's server. */
  elsewhere?(): Promise<OtherApplications | undefined>;
  openElsewhere?(id: string): void;
  create(): Promise<void>;
  rename(name: string): Promise<ApplicationName>;
  /** Deletes the one the page shows; `forGood`: it can't be restored. */
  remove(forGood: boolean): Promise<void>;
  leave(): Promise<void>;
  /** Of those deleted before. */
  restore(application: ListedApplication): Promise<void>;
  deleteForGood(application: ListedApplication): Promise<unknown>;
  /** The visitor whose applications the person just got, by signing in here; `said`: they know. */
  added?(said?: boolean): string | undefined;
}

export function ApplicationsMenu({
  applications,
  className,
}: {
  applications: ApplicationsOfPage;
  className?: string;
}) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const [current, setCurrent] = useState(applications.current);
  const [all, setAll] = useState<MyApplications>();
  const [others, setOthers] = useState<OtherApplications>();
  const [problem, setProblem] = useState<string>();
  const [asking, setAsking] = useState<"rename" | "delete" | "leave" | "deleted">();
  const [visitor, setVisitor] = useState(() => applications.added?.());
  const read = async () => {
    setProblem(undefined);
    // the other side may be away: the list of this one does not wait for it
    void applications.elsewhere?.().then(setOthers, () => setOthers(undefined));
    try {
      const found = await applications.list();
      setAll(found);
      // another page, or its owner, may have given it another name
      const now = found.applications.find(({ id }) => id === current.id);
      if (now) setCurrent(now);
    } catch (e) {
      setProblem(said(e));
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the page starts
  useEffect(() => {
    if (visitor) void read();
  }, []);
  const list = all?.applications;
  const close = () => setAsking(undefined);
  const here = list?.find(({ id }) => id === current.id);
  return (
    <>
      <DropdownMenu onOpenChange={(open) => void (open && read())}>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className={cn("h-7 min-w-0 max-w-56 gap-1 px-2 font-normal", className)}
            aria-label={t("apps.button", "Application {name}, switch or make another", {
              name: current.name,
            })}
          >
            <span className="min-w-0 truncate" dir="auto">
              {current.name}
            </span>
            <Icon name="chevron-down" plain className="size-3.5 shrink-0 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="flex max-h-[70vh] w-80 max-w-[calc(100vw-1rem)] flex-col"
        >
          <DropdownMenuLabel>{t("apps.title", "Your Applications")}</DropdownMenuLabel>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {problem ? (
              <p role="alert" className="px-2 py-1.5 text-destructive text-sm">
                {problem}
              </p>
            ) : !list ? (
              <p className="px-2 py-1.5 text-muted-foreground text-sm">
                {t("apps.loading", "Loading…")}
              </p>
            ) : (
              list.map((one) => (
                <DropdownMenuItem
                  key={one.id}
                  data-application={one.id}
                  aria-current={one.id === current.id ? "page" : undefined}
                  onSelect={() => one.id !== current.id && void applications.open(one)}
                >
                  <Icon
                    name="check"
                    plain
                    className={cn("size-4 shrink-0", one.id !== current.id && "invisible")}
                  />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate">
                      {one.name}
                    </span>
                    <span className="block truncate text-muted-foreground text-xs">
                      {[
                        one.role === "owner" ? "" : t("apps.of", "{owner}'s", { owner: one.owner }),
                        one.id === current.id
                          ? t("apps.here", "Open here")
                          : t("apps.used", "Opened {ago}", {
                              ago: ago(one.used, Date.now(), locale),
                            }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </DropdownMenuItem>
              ))
            )}
            {others ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>
                  {others.host
                    ? t("apps.onServer", "On {host}", { host: others.host })
                    : t("apps.inBrowser", "In This Browser")}
                </DropdownMenuLabel>
                {others.applications.map((one) => (
                  <DropdownMenuItem
                    key={one.id}
                    data-application={one.id}
                    onSelect={() => applications.openElsewhere?.(one.id)}
                  >
                    <Icon
                      name={others.host ? "server" : "laptop"}
                      plain
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="block truncate">
                        {one.name}
                      </span>
                      <span className="block truncate text-muted-foreground text-xs">
                        {t("apps.used", "Opened {ago}", {
                          ago: ago(one.used, Date.now(), locale),
                        })}
                      </span>
                    </span>
                  </DropdownMenuItem>
                ))}
                {others.signIn ? (
                  <DropdownMenuItem onSelect={() => location.assign(others.signIn ?? "")}>
                    <Icon name="door-open" plain className="size-4" />
                    {t("apps.signIn", "Sign In…")}
                  </DropdownMenuItem>
                ) : others.applications.length ? null : (
                  <p className="px-2 py-1.5 text-muted-foreground text-sm">
                    {t("apps.noneThere", "None yet")}
                  </p>
                )}
              </>
            ) : null}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void applications.create()}>
            <Icon name="plus" plain className="size-4" />
            {t("apps.new", "New Application")}
          </DropdownMenuItem>
          {here?.role === "owner" ? (
            <DropdownMenuItem onSelect={() => setAsking("rename")}>
              <Icon name="pencil" plain className="size-4" />
              {t("apps.rename", "Rename…")}
            </DropdownMenuItem>
          ) : null}
          {here ? (
            <DropdownMenuItem onSelect={() => setAsking(here.mine ? "delete" : "leave")}>
              <Icon name={here.mine ? "trash-2" : "door-open"} plain className="size-4" />
              {here.mine ? t("apps.delete", "Delete…") : t("apps.leave", "Leave…")}
            </DropdownMenuItem>
          ) : null}
          {all?.deleted.length ? (
            <DropdownMenuItem onSelect={() => setAsking("deleted")}>
              <Icon name="rotate-ccw" plain className="size-4" />
              {t("apps.deleted", "Deleted Applications ({count})…", { count: all.deleted.length })}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {visitor && list ? (
        <AddedApplications
          names={list.filter((a) => a.runtime.startsWith(`${visitor}/`)).map((a) => a.name)}
          close={() => {
            applications.added?.(true);
            setVisitor(undefined);
          }}
        />
      ) : null}
      {asking === "rename" ? (
        <RenameApplication
          name={current.name}
          rename={async (name) => setCurrent(await applications.rename(name))}
          close={close}
        />
      ) : asking === "delete" && here ? (
        <DeleteApplication
          application={here}
          days={all?.restorableDays ?? 0}
          remove={applications.remove}
          close={close}
        />
      ) : asking === "leave" && here ? (
        <LeaveApplication application={here} leave={applications.leave} close={close} />
      ) : asking === "deleted" && all ? (
        <DeletedApplications
          deleted={all.deleted}
          restore={applications.restore}
          deleteForGood={applications.deleteForGood}
          changed={read}
          close={close}
        />
      ) : null}
    </>
  );
}
