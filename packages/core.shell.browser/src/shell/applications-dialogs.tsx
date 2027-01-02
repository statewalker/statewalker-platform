// What the menu of the person's applications asks (applications-menu.tsx): another name, whether
// to delete the one the page shows or to leave it, and what becomes of those deleted before.

import { Button, Input, Label } from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useContext, useState } from "react";
import type { ListedApplication } from "../connection/index.js";
import { Dialog } from "./dialog.js";
import { PageTexts, useT } from "./workbench.js";

export const said = (e: unknown) => String((e as Error)?.message ?? e);

/** Runs what a button does: one at a time, and a failure is told in the dialog, which stays. */
function useDoing() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (e) {
      setProblem(said(e));
    }
    setBusy(false);
  };
  return { busy, problem, run };
}

const Problem = ({ children }: { children?: ReactNode }) =>
  children ? (
    <p role="alert" className="text-destructive text-sm">
      {children}
    </p>
  ) : null;

/** Delete (it can be restored), Delete for Good, Cancel; and who else loses it. */
export function DeleteApplication({
  application: { name, members = [] },
  days,
  remove,
  close,
}: {
  application: ListedApplication;
  /** How many days it can be restored. */
  days: number;
  remove(forGood: boolean): Promise<void>;
  close(): void;
}) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const { busy, problem, run } = useDoing();
  const names = new Intl.ListFormat(locale).format(members);
  return (
    <Dialog
      title={t("apps.deleteTitle", "Delete “{name}”?", { name })}
      description={[
        members.length
          ? t("apps.deleteShared", "It is deleted for {names} too.", { names })
          : t("apps.deleteAlone", "Nobody else has access to it."),
        days
          ? t(
              "apps.deleteText",
              "Delete keeps it {days} days, and you can restore it from this menu. Delete for Good removes its files and all its data now.",
              { days },
            )
          : t("apps.deleteNow", "Its files and all its data are removed now."),
      ].join("\n\n")}
      onEscape={close}
      footer={
        <>
          {days ? (
            <Button variant="destructive" disabled={busy} onClick={() => run(() => remove(false))}>
              {t("apps.deleteDo", "Delete")}
            </Button>
          ) : null}
          <Button variant="destructive" disabled={busy} onClick={() => run(() => remove(true))}>
            {t("apps.deleteForGood", "Delete for Good")}
          </Button>
          <Button variant="outline" disabled={busy} onClick={close}>
            {t("apps.cancel", "Cancel")}
          </Button>
        </>
      }
    >
      <Problem>{problem}</Problem>
    </Dialog>
  );
}

export function LeaveApplication({
  application: { name, owner },
  leave,
  close,
}: {
  application: ListedApplication;
  leave(): Promise<void>;
  close(): void;
}) {
  const t = useT();
  const { busy, problem, run } = useDoing();
  return (
    <Dialog
      title={t("apps.leaveTitle", "Leave “{name}”?", { name })}
      description={t(
        "apps.leaveText",
        "You lose access to it. Nothing changes for {owner} and the others, and nothing in it is deleted. To come back, ask an owner to add you again.",
        { owner },
      )}
      onEscape={close}
      footer={
        <>
          <Button variant="destructive" disabled={busy} onClick={() => run(leave)}>
            {t("apps.leaveDo", "Leave")}
          </Button>
          <Button variant="outline" disabled={busy} onClick={close}>
            {t("apps.cancel", "Cancel")}
          </Button>
        </>
      }
    >
      <Problem>{problem}</Problem>
    </Dialog>
  );
}

/** What signing in added to the person's applications: those made in this browser before. */
export function AddedApplications({ names, close }: { names: string[]; close(): void }) {
  const t = useT();
  return (
    <Dialog
      title={t("apps.addedTitle", "You are signed in")}
      description={
        names.length
          ? t(
              "apps.addedText",
              "The applications made in this browser before are yours now, and open on all your devices. If one isn't yours, delete it from the menu of applications.",
            )
          : t("apps.addedNone", "Your applications are in the menu at the top.")
      }
      onEscape={close}
      footer={
        <Button data-first onClick={close}>
          {t("apps.close", "Close")}
        </Button>
      }
    >
      {names.length ? (
        <ul className="grid max-h-[40vh] list-disc gap-1 overflow-y-auto ps-5 text-sm">
          {names.map((name, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two may have one name, and none moves
            <li key={i} dir="auto">
              {name}
            </li>
          ))}
        </ul>
      ) : null}
    </Dialog>
  );
}

/** Those the person deleted: each can be restored until its day, or deleted for good. */
export function DeletedApplications({
  deleted,
  restore,
  deleteForGood,
  changed,
  close,
}: {
  deleted: readonly ListedApplication[];
  restore(application: ListedApplication): Promise<void>;
  deleteForGood(application: ListedApplication): Promise<unknown>;
  /** One is gone for good: the list is read again. */
  changed(): Promise<void>;
  close(): void;
}) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const { busy, problem, run } = useDoing();
  // the one that its person is asked about once more
  const [asked, setAsked] = useState("");
  const day = (at: number) => new Date(at).toLocaleDateString(locale, { dateStyle: "medium" });
  return (
    <Dialog
      title={t("apps.deletedTitle", "Deleted Applications")}
      onEscape={close}
      footer={
        <Button variant="outline" onClick={close}>
          {t("apps.close", "Close")}
        </Button>
      }
    >
      <ul className="grid max-h-[50vh] gap-3 overflow-y-auto">
        {deleted.map((one) => (
          <li key={one.id} className="flex flex-wrap items-center gap-2">
            <span className="min-w-40 flex-1">
              <span dir="auto" className="block truncate text-sm">
                {one.name}
              </span>
              <span className="block text-muted-foreground text-xs">
                {t("apps.until", "Can be restored until {day}", { day: day(one.removed ?? 0) })}
              </span>
            </span>
            <Button size="sm" disabled={busy} onClick={() => run(() => restore(one))}>
              {t("apps.restore", "Restore")}
            </Button>
            {asked === one.id ? (
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await deleteForGood(one);
                    await changed();
                  })
                }
              >
                {t("apps.sure", "Delete “{name}” for Good", { name: one.name })}
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsked(one.id)}>
                {t("apps.deleteForGood", "Delete for Good")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {deleted.length ? null : (
        <p className="text-muted-foreground text-sm">{t("apps.noneDeleted", "None any more.")}</p>
      )}
      <Problem>{problem}</Problem>
    </Dialog>
  );
}

export function RenameApplication({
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
