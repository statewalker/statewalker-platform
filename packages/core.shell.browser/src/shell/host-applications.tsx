// Everybody's applications on the server, for its keepers (statewalker-root#1364): found by a word,
// with what they hold and used in this month, and deleted. A part of the settings' "People".

import { Alert, AlertDescription, Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { useContext, useEffect, useState } from "react";
import type { HostPeople, person } from "../connection/index.js";
import { ago } from "./bell.js";
import { sizeText } from "./browser-data-settings.js";
import { PageTexts, useT } from "./workbench.js";

type Found = NonNullable<HostPeople["found"]>;
export type AskHost = (typeof person)["people"];

/** How long typing rests before the host is asked (ms). */
const REST = 300;

export function HostApplications({
  people,
  search,
  changes,
  deleted,
}: {
  people: AskHost;
  search: string;
  /** Another number: the list is read again. */
  changes: number;
  deleted(now: HostPeople): void;
}) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const [found, setFound] = useState<Found>();
  const [asking, setAsking] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [again, setAgain] = useState(0);
  const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a change is a reason to ask again
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        people("applications", JSON.stringify({ search })).then(
          (now) => {
            if (!current) return;
            setFound(now.found);
            setError("");
          },
          (e) => current && setError(messageOf(e)),
        ),
      search ? REST : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [people, search, changes, again]);

  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await what();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const more = (all: Found) =>
    run(async () => {
      const from = all.applications.length;
      const { found: next } = await people("applications", JSON.stringify({ search, from }));
      if (!next) return;
      const known = new Set(all.applications.map((a) => a.id));
      const added = next.applications.filter((a) => !known.has(a.id));
      setFound({ ...next, applications: [...all.applications, ...added] });
    });
  const remove = (id: string, forGood: boolean) =>
    run(async () => {
      deleted(await people("delete-application", JSON.stringify({ id, forGood })));
      setAsking(undefined);
      setAgain((n) => n + 1);
    });
  const count = (n: number) => new Intl.NumberFormat(locale).format(n);

  return (
    <section
      className="mt-2 grid w-full justify-items-start gap-2"
      aria-label={t("hostApps.title", "Applications")}
    >
      <h3 className="font-medium">
        {t("hostApps.title", "Applications")}{" "}
        {found ? (
          <span className="font-normal text-muted-foreground">
            {count(found.total)} · {sizeText(found.bytes, locale)}
          </span>
        ) : null}
      </h3>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      {found && !found.total ? (
        <p className="text-muted-foreground">{t("hostApps.none", "No applications found.")}</p>
      ) : null}
      <ul className="grid w-full gap-2">
        {found?.applications.map((one) => (
          <li key={one.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 flex-1">
              <span className="block">
                {one.name}{" "}
                <span className="text-muted-foreground">
                  {t("apps.of", "of {owner}", { owner: one.owner })}
                  {one.members.length
                    ? `, ${t("hostApps.with", "shared with {names}", { names: one.members.join(", ") })}`
                    : ""}
                </span>
              </span>
              <span className="block text-xs text-muted-foreground">
                {one.removed
                  ? t("hostApps.removed", "Deleted, can be restored until {date}", {
                      date: new Date(one.removed).toLocaleDateString(locale),
                    })
                  : t("apps.used", "Opened {ago}", { ago: ago(one.used, Date.now(), locale) })}
                {" · "}
                {sizeText(one.bytes, locale)}
                {" · "}
                {t("hostApps.month", "{requests} requests and {tokens} model tokens this month", {
                  requests: count(one.requests),
                  tokens: count(one.modelTokens),
                })}
                {" · "}
                <code>{one.id}</code>
              </span>
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={t("hostApps.deleteNamed", "Delete the application {name}…", {
                name: one.name,
              })}
              onClick={() => setAsking(one.id)}
            >
              {t("apps.delete", "Delete…")}
            </Button>
            {asking === one.id ? (
              <Alert variant="destructive" className="basis-full">
                <Icon name="alert" />
                <AlertDescription>
                  {one.removed
                    ? t(
                        "hostApps.goneWarning",
                        "{owner} can no longer restore “{name}”: its files and all its data are deleted at once.",
                        { owner: one.owner, name: one.name },
                      )
                    : t(
                        "hostApps.warning",
                        "“{name}” closes for everybody who uses it. After “Delete”, {owner} can restore it for a while. “Delete for Good” removes its files and all its data at once.",
                        { owner: one.owner, name: one.name },
                      )}
                  <span className="mt-2 flex flex-wrap gap-2">
                    {one.removed ? null : (
                      <Button size="sm" disabled={busy} onClick={() => void remove(one.id, false)}>
                        {t("hostApps.delete", "Delete")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void remove(one.id, true)}
                    >
                      {t("people.delete.confirm", "Delete for Good")}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setAsking(undefined)}>
                      {t("people.cancel", "Cancel")}
                    </Button>
                  </span>
                </AlertDescription>
              </Alert>
            ) : null}
          </li>
        ))}
      </ul>
      {found && found.total > found.applications.length ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void more(found)}>
          {t("people.more", "Show More")}
        </Button>
      ) : null}
    </section>
  );
}
