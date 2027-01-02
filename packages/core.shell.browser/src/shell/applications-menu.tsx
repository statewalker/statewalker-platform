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
  Input,
  Label,
} from "@statewalker/core.ui.view-shadcn";
import { useContext, useState } from "react";
import type { ApplicationName, ListedApplication } from "../connection/index.js";
import { ago } from "./bell.js";
import { Dialog } from "./dialog.js";
import { PageTexts, useT } from "./workbench.js";

/** What the menu does (connection/applications.ts). */
export interface ApplicationsOfPage {
  /** The one the page shows. */
  current: ApplicationName;
  list(): Promise<ListedApplication[]>;
  open(application: ListedApplication): Promise<void>;
  create(): Promise<void>;
  rename(name: string): Promise<ApplicationName>;
}

const said = (e: unknown) => String((e as Error)?.message ?? e);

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
  const [list, setList] = useState<ListedApplication[]>();
  const [problem, setProblem] = useState<string>();
  const [renaming, setRenaming] = useState(false);
  const read = async () => {
    setProblem(undefined);
    try {
      const all = await applications.list();
      setList(all);
      // another page, or its owner, may have given it another name
      const now = all.find(({ id }) => id === current.id);
      if (now) setCurrent(now);
    } catch (e) {
      setProblem(said(e));
    }
  };
  const mine = list?.find(({ id }) => id === current.id);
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
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void applications.create()}>
            <Icon name="plus" plain className="size-4" />
            {t("apps.new", "New Application")}
          </DropdownMenuItem>
          {mine?.role === "owner" ? (
            <DropdownMenuItem onSelect={() => setRenaming(true)}>
              <Icon name="pencil" plain className="size-4" />
              {t("apps.rename", "Rename…")}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {renaming ? (
        <Rename
          name={current.name}
          rename={async (name) => setCurrent(await applications.rename(name))}
          close={() => setRenaming(false)}
        />
      ) : null}
    </>
  );
}

function Rename({
  name,
  rename,
  close,
}: {
  name: string;
  rename(name: string): Promise<void>;
  close(): void;
}) {
  const t = useT();
  const [given, setGiven] = useState(name);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title={t("apps.renameTitle", "Rename the Application")}
      description={t(
        "apps.renameText",
        "Everybody who can open it sees this name. Its address stays the same.",
      )}
      onEscape={close}
      footer={
        <>
          <Button type="submit" form="rename-application" disabled={busy || !given.trim()}>
            {t("apps.renameDo", "Rename")}
          </Button>
          <Button variant="outline" onClick={close}>
            {t("apps.cancel", "Cancel")}
          </Button>
        </>
      }
    >
      <form
        id="rename-application"
        className="grid gap-1.5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!given.trim()) return;
          setBusy(true);
          try {
            await rename(given);
            close();
          } catch (failure) {
            setProblem(said(failure));
            setBusy(false);
          }
        }}
      >
        <Label htmlFor="application-name">{t("apps.name", "Name")}</Label>
        <Input
          id="application-name"
          dir="auto"
          maxLength={80}
          value={given}
          aria-invalid={!!problem}
          aria-describedby={problem ? "application-problem" : undefined}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setGiven(e.target.value)}
        />
        {problem ? (
          <p id="application-problem" role="alert" className="text-destructive text-sm">
            {problem}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
