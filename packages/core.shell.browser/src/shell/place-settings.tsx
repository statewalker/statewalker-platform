// "Where this application runs", a group of the settings dialog: in this tab, with the way to a
// server where it goes on while the browser is closed, or on the server already
// (statewalker/statewalker-root#1222). The workbench's `place` view, which has no data: only the
// page knows where its application runs. And `MovedAway`, in place of the application once it left.

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import { useEffect, useState } from "react";
import { type Departure, type Elsewhere, moving } from "../connection/index.js";
import { useT } from "./workbench.js";

type Reasons = { message: string; optional?: true }[];
type Moving = Pick<typeof moving, "here" | "owner" | "elsewhere" | "ask" | "move" | "link">;
const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

export function PlaceSettings({
  place = moving,
  go = (href) => location.assign(href),
}: {
  place?: Moving;
  go?: (href: string) => void;
}) {
  const t = useT();
  // null: there is no server behind this page
  const [to, setTo] = useState<Elsewhere | null>();
  const [reasons, setReasons] = useState<Reasons>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!place.here) return;
    let shown = true;
    place
      .elsewhere()
      .then(async (found) => {
        if (!shown) return;
        setTo(found ?? null);
        if (found?.name !== place.owner()) return;
        const answer = await place.ask();
        if (shown) setReasons(answer.reasons);
      })
      .catch((e) => shown && setError(messageOf(e)));
    return () => {
      shown = false;
    };
  }, [place]);

  const move = async () => {
    setBusy(true);
    setError("");
    try {
      const answer = await place.move(!!reasons?.length);
      if (answer.ok) return go(place.link());
      setReasons(answer.reasons);
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };

  if (!place.here)
    return (
      <p className="text-sm">
        {t("place.server", "It runs on this server, and goes on when you close this page.")}
      </p>
    );
  const host = to?.host ?? "";
  const refused = reasons?.some((r) => !r.optional);
  return (
    <div className="grid justify-items-start gap-2 text-sm">
      <p>{t("place.tab", "It runs in this browser tab, and stops when you close it.")}</p>
      {to === null ? (
        <p className="text-muted-foreground">
          {t("place.none", "This page has no server that the application could move to.")}
        </p>
      ) : to && to.name === undefined ? (
        <p className="text-muted-foreground">
          {t(
            "place.nobody",
            "To move it to {host}, first sign in there with this browser, by an invitation.",
            { host },
          )}
        </p>
      ) : to && to.name !== place.owner() ? (
        <p className="text-muted-foreground">
          {t(
            "place.other",
            "It belongs to “{owner}” in this browser, and you are “{name}” on {host}: only an application of your own can move there.",
            { owner: place.owner(), name: to.name ?? "", host },
          )}
        </p>
      ) : reasons ? (
        <>
          <p className="text-muted-foreground">
            {t(
              "place.about",
              "On {host} it goes on when this browser is closed or offline, with what it is doing now. It leaves this browser: it always runs in one place.",
              { host },
            )}
          </p>
          {reasons.length ? (
            <Alert variant={refused ? "destructive" : "default"}>
              <Icon name="alert" />
              <AlertTitle>
                {refused
                  ? t("place.refused", "It can't move to {host} now", { host })
                  : t("place.without", "What stays behind or won't work there")}
              </AlertTitle>
              <AlertDescription>
                <ul className="list-disc ps-4">
                  {reasons.map((r) => (
                    <li key={r.message}>{r.message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          {refused ? null : (
            <Button size="sm" disabled={busy} onClick={() => void move()}>
              {busy
                ? t("place.moving", "Moving…")
                : reasons.length
                  ? t("place.moveAnyway", "Move to {host} Without These", { host })
                  : t("place.move", "Move to {host}", { host })}
            </Button>
          )}
        </>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <Icon name="alert" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

/** The application left this tab: where it is, and the way there. */
export class Moved extends Error {
  constructor(readonly departure: Departure) {
    super(`The application moved to ${departure.to}`);
  }
}

export function MovedAway({
  departure: { to, state },
  href = moving.link(),
}: {
  departure: Departure;
  href?: string;
}) {
  const t = useT();
  const host = new URL(to).host;
  return (
    <div className="flex h-dvh items-start justify-center p-6">
      <Alert className="max-w-xl">
        <Icon name="info" />
        <AlertTitle>{t("moved.title", "This application now runs on {host}", { host })}</AlertTitle>
        <AlertDescription>
          {state === "gone"
            ? t("moved.text", "It moved there from this browser, with everything in it.")
            : t(
                "moved.opening",
                "It moved there, but {host} has not answered that it is ready. Reload this page to ask again.",
                { host },
              )}
          <span className="mt-2 flex flex-wrap gap-2">
            {state === "gone" ? (
              <Button size="sm" onClick={() => location.assign(href)}>
                {t("moved.open", "Open It There")}
              </Button>
            ) : (
              <Button size="sm" onClick={() => location.reload()}>
                {t("moved.reload", "Reload")}
              </Button>
            )}
          </span>
        </AlertDescription>
      </Alert>
    </div>
  );
}
