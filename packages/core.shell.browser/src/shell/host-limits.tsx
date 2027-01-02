// What people may have on the server, and the clean-up of visitors who never came back, for its
// keepers (statewalker-root#1363, #1364). Parts of the settings' "People".

import {
  Alert,
  AlertDescription,
  Button,
  Icon,
  Input,
  Switch,
} from "@statewalker/core.ui.view-shadcn";
import { useContext, useId, useState } from "react";
import type { HostLimit, HostPeople } from "../connection/index.js";
import { ago } from "./bell.js";
import { sizeText } from "./browser-data-settings.js";
import type { AskHost } from "./host-applications.js";
import { PageTexts, useT } from "./workbench.js";

const MB = 1024 * 1024;
const messageOf = (e: unknown) => String((e as Error)?.message ?? e);
/** What is typed as a whole number; undefined for nothing, NaN for what is none. */
const number = (text: string): number | undefined =>
  text.trim() ? (/^\d{1,9}$/.test(text.trim()) ? Number(text) : Number.NaN) : undefined;
const typed = (n: number | undefined) => (n === undefined ? "" : String(n));

type Kind = "visitor" | "person";
type Typed = Record<Kind, { applications: string; storage: string }>;
const typedOf = ({ applications, storage }: HostLimit) => ({
  applications: typed(applications),
  storage: typed(storage === undefined ? undefined : Math.round(storage / MB)),
});

export function HostLimits({
  people,
  limits,
  saved,
}: {
  people: AskHost;
  limits: NonNullable<HostPeople["limits"]>;
  saved(now: HostPeople): void;
}) {
  const t = useT();
  const now: Typed = { visitor: typedOf(limits.visitor), person: typedOf(limits.person) };
  const [changed, setChanged] = useState<Typed>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = changed ?? now;
  const numbers = (["visitor", "person"] as const).flatMap((kind) => [
    number(shown[kind].applications),
    number(shown[kind].storage),
  ]);
  const wrong = numbers.some((n) => Number.isNaN(n));
  const save = async () => {
    const [vApps, vStorage, pApps, pStorage] = numbers;
    const limit = (applications?: number, storage?: number): HostLimit => ({
      ...(applications === undefined ? {} : { applications }),
      ...(storage === undefined ? {} : { storage: storage * MB }),
    });
    setBusy(true);
    setError("");
    try {
      const given = { visitor: limit(vApps, vStorage), person: limit(pApps, pStorage) };
      saved(await people("limits", JSON.stringify(given)));
      setChanged(undefined);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const rows: [Kind, string][] = [
    ["visitor", t("limits.visitors", "Visitors")],
    ["person", t("limits.people", "Everybody else")],
  ];
  const columns = [
    ["applications", t("limits.applications", "Applications")],
    ["storage", t("limits.storage", "Storage (MB)")],
  ] as const;
  return (
    <form
      className="mt-2 grid w-full justify-items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !wrong && changed) void save();
      }}
    >
      <h3 className="font-medium">{t("limits.title", "Limits for each person")}</h3>
      <p className="text-muted-foreground">
        {t("limits.about", "An empty field is no limit. Keepers have none.")}
      </p>
      <table>
        <thead>
          <tr className="text-muted-foreground">
            <td />
            {columns.map(([key, title]) => (
              <th key={key} className="pb-1 pe-3 text-start font-normal">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([kind, title]) => (
            <tr key={kind}>
              <th className="py-1 pe-4 text-start font-normal">{title}</th>
              {columns.map(([key, column]) => (
                <td key={key} className="py-1 pe-3">
                  <Input
                    className="w-28"
                    inputMode="numeric"
                    aria-label={`${title}: ${column}`}
                    aria-invalid={Number.isNaN(number(shown[kind][key]))}
                    value={shown[kind][key]}
                    onChange={(e) =>
                      setChanged({ ...shown, [kind]: { ...shown[kind], [key]: e.target.value } })
                    }
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {error || wrong ? (
        <p role="alert" className="text-destructive">
          {error || t("limits.wrong", "Type whole numbers, or nothing.")}
        </p>
      ) : null}
      <Button type="submit" size="sm" disabled={busy || wrong || !changed}>
        {t("limits.save", "Save Limits")}
      </Button>
    </form>
  );
}

/** How long a visitor is away before a clean-up, as the form proposes (days). */
const DAYS = 90;

export function HostCleanUp({
  people,
  after,
  changed,
}: {
  people: AskHost;
  after: number | undefined;
  changed(now: HostPeople): void;
}) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const field = useId();
  const [text, setText] = useState(() => String(after ?? DAYS));
  const [idle, setIdle] = useState<NonNullable<HostPeople["idle"]>>();
  const [done, setDone] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const days = number(text) ?? Number.NaN;
  const wrong = !(days >= 1 && days <= 3650);

  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setDone(undefined);
    try {
      await what();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const look = () =>
    run(async () => setIdle((await people("clean-up", JSON.stringify({ days }))).idle ?? []));
  const clean = () =>
    run(async () => {
      const now = await people("clean-up", JSON.stringify({ days, now: true }));
      setIdle(undefined);
      setDone(now.idle?.length ?? 0);
      changed(now);
    });
  const nightly = (at: number | null) =>
    run(async () => changed(await people("clean-nightly", JSON.stringify({ days: at }))));

  return (
    <section
      className="mt-2 grid w-full justify-items-start gap-2"
      aria-label={t("cleanUp.title", "Clean up")}
    >
      <h3 className="font-medium">{t("cleanUp.title", "Clean up")}</h3>
      <p className="text-muted-foreground">
        {t(
          "cleanUp.about",
          "Deletes visitors nobody has seen for a while, with their applications and keys, for good. Who signed in with a passkey, was invited or is trusted stays, and so do visitors who share an application of theirs with one of them.",
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={field}>{t("cleanUp.days", "Days without any activity")}</label>
        <Input
          id={field}
          className="w-20"
          inputMode="numeric"
          aria-invalid={wrong}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setIdle(undefined);
            setDone(undefined);
          }}
        />
        <Button size="sm" variant="outline" disabled={busy || wrong} onClick={() => void look()}>
          {t("cleanUp.look", "Show Who That Is")}
        </Button>
        {after !== undefined && days !== after ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy || wrong}
            onClick={() => void nightly(days)}
          >
            {t("cleanUp.change", "Use for Every Night")}
          </Button>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <Switch
          aria-label={t("cleanUp.nightly", "Clean up every night")}
          checked={after !== undefined}
          disabled={busy || (after === undefined && wrong)}
          onCheckedChange={(on) => void nightly(on ? days : null)}
        />
        <span>
          {after === undefined
            ? t("cleanUp.nightly", "Clean up every night")
            : t("cleanUp.nightlyOn", "Clean up every night: visitors away for {days} days", {
                days: after,
              })}
        </span>
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      {done !== undefined ? (
        <p role="status">
          {t("cleanUp.done", "Visitors deleted: {count}.", {
            count: done,
          })}
        </p>
      ) : null}
      {idle && !idle.length ? (
        <p role="status">{t("cleanUp.none", "No visitor was away for so long.")}</p>
      ) : null}
      {idle?.length ? (
        <Alert variant="destructive">
          <Icon name="alert" />
          <AlertDescription>
            {t("cleanUp.warning", "Visitors to delete for good: {count}, with {size} in all.", {
              count: idle.length,
              size: sizeText(
                idle.reduce((n, i) => n + i.bytes, 0),
                locale,
              ),
            })}
            <ul className="mt-1 max-h-48 overflow-y-auto">
              {idle.map((i) => (
                <li key={i.name}>
                  {i.name} · {ago(i.used, Date.now(), locale)}
                </li>
              ))}
            </ul>
            <span className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void clean()}>
                {t("people.delete.confirm", "Delete for Good")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setIdle(undefined)}>
                {t("people.cancel", "Cancel")}
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : null}
    </section>
  );
}
