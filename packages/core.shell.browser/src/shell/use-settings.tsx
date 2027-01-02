// "Storage and use", a group of the settings dialog: what the person's own applications hold on this
// server and used in a month, against the storage they may have (statewalker-root#1363). The
// workbench's `use` view, which has no data: the page asks the host as its person, and no runtime
// learns of their other applications.

import { Alert, AlertDescription, Button, Icon, Progress } from "@statewalker/core.ui.view-shadcn";
import { useContext, useEffect, useState } from "react";
import { type MonthOfUse, useOfMonth } from "../connection/index.js";
import { sizeText } from "./browser-data-settings.js";
import { PageTexts, useT } from "./workbench.js";

/** `month` ("2027-01") moved by `by` months. */
const moved = (month: string, by: number): string => {
  const [year = 0, at = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, at - 1 + by, 1)).toISOString().slice(0, 7);
};
const thisMonth = () => new Date().toISOString().slice(0, 7);

type Sums = Omit<MonthOfUse["applications"][number], "id" | "name" | "held" | "removed">;
const NONE: Sums = {
  ...{ bytes: 0, requests: 0, received: 0, sent: 0, minutes: 0 },
  ...{ rowsRead: 0, rowsWritten: 0, modelTokens: 0 },
};
const sumOf = (all: MonthOfUse["applications"]): Sums =>
  all.reduce((sum, one) => {
    const next = { ...sum };
    for (const k of Object.keys(NONE) as (keyof Sums)[]) next[k] += one[k];
    return next;
  }, NONE);

export function UseSettings({
  read = useOfMonth,
}: {
  read?: (month: string) => Promise<MonthOfUse>;
}) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const [month, setMonth] = useState(thisMonth);
  const [use, setUse] = useState<MonthOfUse>();
  const [error, setError] = useState("");
  useEffect(() => {
    let shown = true;
    read(month).then(
      (u) => {
        if (!shown) return;
        setUse(u);
        setError("");
      },
      (e) => shown && setError(String((e as Error)?.message ?? e)),
    );
    return () => {
      shown = false;
    };
  }, [month, read]);

  const size = (bytes: number) => sizeText(bytes, locale);
  const count = (n: number) => new Intl.NumberFormat(locale).format(n);
  const time = (minutes: number) =>
    minutes < 60
      ? t("use.minutes", "{minutes} min", { minutes: count(minutes) })
      : t("use.hours", "{hours} h", { hours: count(Math.round(minutes / 6) / 10) });
  if (error)
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  if (!use)
    return <p className="text-sm text-muted-foreground">{t("use.reading", "One moment…")}</p>;
  const { bytes, limit, applications } = use;
  const full = limit !== undefined && bytes >= limit;
  const sum = sumOf(applications);
  const name = new Intl.DateTimeFormat(locale, {
    ...{ month: "long", year: "numeric", timeZone: "UTC" },
  } as const).format(new Date(`${use.month}-01`));
  const facts: [string, string][] = [
    [t("use.requests", "Requests"), count(sum.requests)],
    [t("use.time", "Time in use"), time(sum.minutes)],
    [t("use.tokens", "Model tokens"), count(sum.modelTokens)],
    [t("use.received", "Received"), size(sum.received)],
    [t("use.sent", "Sent"), size(sum.sent)],
    [t("use.rows", "Database rows read and written"), count(sum.rowsRead + sum.rowsWritten)],
  ];
  return (
    <div className="grid gap-5 text-sm">
      <section className="grid gap-2">
        <h3 className="font-medium">{t("use.storage", "Storage now")}</h3>
        <p>
          {limit === undefined
            ? size(bytes)
            : t("use.of", "{used} of {limit}", { used: size(bytes), limit: size(limit) })}
        </p>
        {limit !== undefined ? (
          <Progress
            aria-label={t("use.storage", "Storage now")}
            value={Math.min(100, (bytes / Math.max(limit, 1)) * 100)}
          />
        ) : null}
        {full ? (
          <Alert variant="destructive">
            <AlertDescription>
              {t(
                "use.full",
                "Your storage is full. You can still read and delete. Delete files, or an application for good, to make room.",
              )}
            </AlertDescription>
          </Alert>
        ) : null}
      </section>
      <section className="grid gap-3">
        <div className="flex items-center gap-1">
          <h3 className="me-auto font-medium" aria-live="polite">
            {name}
          </h3>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("use.before", "Previous month")}
            onClick={() => setMonth(moved(month, -1))}
          >
            <Icon name="chevron-left" className="rtl:rotate-180" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("use.after", "Next month")}
            disabled={month >= thisMonth()}
            onClick={() => setMonth(moved(month, 1))}
          >
            <Icon name="chevron-right" className="rtl:rotate-180" />
          </Button>
        </div>
        {applications.length ? (
          <>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
              {facts.map(([what, value]) => (
                <div key={what}>
                  <dt className="text-muted-foreground">{what}</dt>
                  <dd className="font-medium tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="overflow-x-auto">
              <table className="w-full tabular-nums">
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th className="py-1.5 pe-3 text-start font-normal">
                      {t("use.application", "Application")}
                    </th>
                    {[
                      t("use.most", "Most storage"),
                      t("use.requests", "Requests"),
                      t("use.time", "Time in use"),
                      t("use.tokens", "Model tokens"),
                    ].map((head) => (
                      <th key={head} className="py-1.5 ps-3 text-end font-normal">
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {applications.map((one) => (
                    <tr key={one.id} className="border-b last:border-0">
                      <td className="py-1.5 pe-3" dir="auto">
                        {one.name ?? t("use.gone", "Deleted for good")}
                        {one.removed ? (
                          <span className="text-muted-foreground">
                            {" "}
                            {t("use.removed", "(deleted, can be restored)")}
                          </span>
                        ) : null}
                      </td>
                      {[size(one.bytes), count(one.requests), time(one.minutes)].map((v, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: the columns never move
                        <td key={i} className="py-1.5 ps-3 text-end whitespace-nowrap">
                          {v}
                        </td>
                      ))}
                      <td className="py-1.5 ps-3 text-end">{count(one.modelTokens)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="text-muted-foreground">{t("use.none", "Nothing was used.")}</p>
        )}
        <p className="text-muted-foreground">
          {t(
            "use.note",
            "Counted for the applications you own, in days of UTC. What was used in the last half minute may be missing.",
          )}
        </p>
      </section>
    </div>
  );
}
