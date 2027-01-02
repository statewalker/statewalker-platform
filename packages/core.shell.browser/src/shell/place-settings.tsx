// "Where this application runs", a group of the settings dialog: in this tab, with the way to a
// server where it goes on while the browser is closed (statewalker/statewalker-root#1222), or on the
// server, with the way to work on it offline (#1223). The workbench's `place` view, which has no
// data: only the page knows where its application runs. And, in place of the application once it is
// elsewhere: `MovedAway` in the tab it left, `TakenAway` on the server.

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useEffect, useState } from "react";
import {
  type Away,
  type Elsewhere,
  type Kept,
  type MoveAnswer,
  type MoveNote,
  moving,
  offline,
} from "../connection/index.js";
import { useT } from "./workbench.js";

type Reasons = { message: string; optional?: true }[];
type Moving = Pick<
  typeof moving,
  | "here"
  | "owner"
  | "elsewhere"
  | "ask"
  | "move"
  | "link"
  | "canTake"
  | "take"
  | "linkHere"
  | "signInLink"
>;
const messageOf = (e: unknown) => String((e as Error)?.message ?? e);
const go = (href: string) => location.assign(href);

/** Kept by the tab over its page's change: the application was moved from the settings dialog. */
const CAME = "statewalker:came";
/** Whether the application just moved to where this page runs, told once. */
export function cameHere(): boolean {
  try {
    const came = !!sessionStorage.getItem(CAME);
    sessionStorage.removeItem(CAME);
    return came;
  } catch {
    return false;
  }
}

/** A moment as people read it: "31 Dec 2026, 18:27". */
const moment = (at: string) =>
  new Date(at).toLocaleString(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

function Failed({ error }: { error: string }) {
  return error ? (
    <Alert variant="destructive">
      <Icon name="alert" />
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  ) : null;
}

/** What stands against a move, or stays behind. */
function Against({ title, reasons }: { title: string; reasons: Reasons }) {
  return reasons.length ? (
    <Alert variant={reasons.some((r) => !r.optional) ? "destructive" : "default"}>
      <Icon name="alert" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <ul className="list-disc ps-4">
          {reasons.map((r) => (
            <li key={r.message}>{r.message}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  ) : null;
}

/** A move asked for by a button: refused, it tells why, and goes without what can't come once asked
 * again. */
function useMove(act: (without: boolean) => Promise<MoveAnswer>, then: () => void) {
  const [reasons, setReasons] = useState<Reasons>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const start = async () => {
    setBusy(true);
    setError("");
    try {
      const answer = await act(!!reasons?.length);
      if (answer.ok) {
        try {
          sessionStorage.setItem(CAME, "1");
        } catch {
          // the dialog shows once more
        }
        return then();
      }
      setReasons(answer.reasons);
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  return { reasons, setReasons, busy, error, setError, start };
}

/** What the page in this tab can promise without a network: that it opens, and that the browser does
 * not clear it. */
export interface Keeping {
  whenKept(): Promise<Kept>;
  kept(): Promise<Kept>;
  isProtected(): Promise<boolean>;
}
const thisPage: Keeping = {
  kept: () => offline.kept(),
  whenKept: () => offline.whenKept(),
  isProtected: async () => (await navigator.storage?.persisted?.().catch(() => false)) ?? false,
};

function WithoutNetwork({ keeping }: { keeping: Keeping }) {
  const t = useT();
  const [kept, setKept] = useState<Kept>();
  const [safe, setSafe] = useState(true);
  useEffect(() => {
    let shown = true;
    const tell = (k: Kept) => shown && setKept(k);
    keeping.kept().then(tell);
    keeping.whenKept().then(tell);
    keeping.isProtected().then((yes) => shown && setSafe(yes));
    return () => {
      shown = false;
    };
  }, [keeping]);
  return (
    <>
      {kept ? (
        <p role="status" className="text-muted-foreground">
          {kept === "yes"
            ? t("place.kept", "This page opens without a network too.")
            : kept === "keeping"
              ? t("place.keeping", "Keeping this page for use without a network…")
              : t(
                  "place.notKept",
                  "This page can't be kept here: without a network, the application goes on only while this tab stays open.",
                )}
        </p>
      ) : null}
      {safe ? null : (
        <Alert>
          <Icon name="alert" />
          <AlertTitle>
            {t(
              "place.unprotected",
              "This browser may clear the application when its disk runs low",
            )}
          </AlertTitle>
          <AlertDescription>
            {t(
              "place.unprotectedText",
              "It did not agree to keep it. Bring the application back soon, or ask again under Data kept in this browser.",
            )}
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}

type Props = { place?: Moving; keeping?: Keeping; go?: (href: string) => void };

export function PlaceSettings({ place = moving, ...rest }: Props) {
  return place.here ? <InTab place={place} {...rest} /> : <OnServer place={place} {...rest} />;
}

function InTab({ place = moving, keeping = thisPage, go: to = go }: Props) {
  const t = useT();
  // null: there is no server behind this page
  const [server, setServer] = useState<Elsewhere | null>();
  const { reasons, setReasons, busy, error, setError, start } = useMove(place.move, () =>
    to(place.link()),
  );
  useEffect(() => {
    let shown = true;
    place
      .elsewhere()
      .then(async (found) => {
        if (!shown) return;
        setServer(found ?? null);
        if (found?.away || found?.lent?.tookBack || !found) return;
        // who only comes there by moving it is asked about it then
        if (!found.name && found.open) setReasons([]);
        if (!found.name || !found.mine) return;
        const answer = await place.ask();
        if (shown) setReasons(answer.reasons);
      })
      .catch((e) => shown && setError(messageOf(e)));
    return () => {
      shown = false;
    };
  }, [place]);

  const { host = "", lent, name } = server ?? {};
  const back = lent && !lent.tookBack;
  const refused = reasons?.some((r) => !r.optional);
  const note = (text: string) => <p className="text-muted-foreground">{text}</p>;
  return (
    <div className="grid justify-items-start gap-2 text-sm">
      <p>
        {back
          ? t("place.lent", "You work on it offline: it came from {host} on {date}.", {
              host,
              date: moment(lent.since),
            })
          : t("place.tab", "It runs in this browser tab, and stops when you close it.")}
      </p>
      {back ? <WithoutNetwork keeping={keeping} /> : null}
      {server === null ? (
        note(t("place.none", "This page has no server that the application could move to."))
      ) : !server ? null : lent?.tookBack ? (
        note(
          t(
            "place.tookBack",
            "{host} took its own copy back on {date}, so this one can't return there. It stays in this browser, with what you did in it, as an application of its own.",
            { host, date: moment(lent.tookBack) },
          ),
        )
      ) : server.away ? (
        note(
          t("place.away", "{host} does not answer now: try again when you are online.", {
            host,
          }),
        )
      ) : name === undefined && !server.open ? (
        <>
          {note(
            t(
              "place.nobody",
              "To move it to {host}, first sign in there with this browser, by an invitation or a passkey.",
              { host },
            ),
          )}
          <Button size="sm" variant="outline" onClick={() => to(place.signInLink())}>
            {t("place.signIn", "Sign In There")}
          </Button>
        </>
      ) : name !== undefined && !server.mine ? (
        note(
          t(
            "place.other",
            "It belongs to “{owner}” in this browser, and you are “{name}” on {host}: only an application of your own can move there.",
            { owner: place.owner(), name, host },
          ),
        )
      ) : null}
      {reasons ? (
        <>
          {note(
            t(
              "place.about",
              "On {host} it goes on when this browser is closed or offline, with what it is doing now. It leaves this browser: it always runs in one place.",
              { host },
            ),
          )}
          <Against
            title={
              refused
                ? t("place.refused", "It can't move to {host} now", { host })
                : t("place.without", "What stays behind or won't work there")
            }
            reasons={reasons}
          />
          {refused ? null : (
            <Button size="sm" disabled={busy} onClick={() => void start()}>
              {busy
                ? t("place.moving", "Moving…")
                : reasons.length
                  ? t("place.moveAnyway", "Move to {host} Without These", { host })
                  : back
                    ? t("place.back", "Bring Back to {host}", { host })
                    : t("place.move", "Move to {host}", { host })}
            </Button>
          )}
        </>
      ) : null}
      <Failed error={error} />
    </div>
  );
}

function OnServer({ place = moving, go: to = go }: Props) {
  const t = useT();
  const [can, setCan] = useState(false);
  const { reasons = [], busy, error, start } = useMove(place.take, () => to(place.linkHere()));
  useEffect(() => {
    let shown = true;
    place.canTake().then(
      (yes) => shown && setCan(yes),
      () => {}, // not known: nothing is offered
    );
    return () => {
      shown = false;
    };
  }, [place]);
  const refused = reasons.some((r) => !r.optional);
  return (
    <div className="grid justify-items-start gap-2 text-sm">
      <p>{t("place.server", "It runs on this server, and goes on when you close this page.")}</p>
      {can ? (
        <>
          <p className="text-muted-foreground">
            {t(
              "place.offline",
              "Take it offline to work on it in this browser without a network. Until you bring it back, nobody can open it here.",
            )}
          </p>
          <Against
            title={
              refused
                ? t("place.notOffline", "It can't come to this browser now")
                : t("place.stays", "What stays on the server or won't work in this browser")
            }
            reasons={reasons}
          />
          <Button size="sm" disabled={busy} onClick={() => void start()}>
            {busy
              ? t("place.moving", "Moving…")
              : refused || !reasons.length
                ? t("place.take", "Take Offline")
                : t("place.takeAnyway", "Take Offline Without These")}
          </Button>
        </>
      ) : null}
      <Failed error={error} />
    </div>
  );
}

/** A page in place of an application that is not here. */
function NotHere({ title, text, children }: Record<"title" | "text" | "children", ReactNode>) {
  return (
    <div className="flex h-dvh items-start justify-center p-6">
      <Alert className="max-w-xl">
        <Icon name="info" />
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>
          {text}
          <span className="mt-2 flex flex-wrap gap-2">{children}</span>
        </AlertDescription>
      </Alert>
    </div>
  );
}

/** The application left this tab: where it is, and the way there. */
export class Moved extends Error {
  constructor(readonly note: Pick<MoveNote, "to" | "state">) {
    super(`The application moved to ${note.to}`);
  }
}

export function MovedAway({
  note: { to, state },
  href = moving.link(),
}: {
  note: Pick<MoveNote, "to" | "state">;
  href?: string;
}) {
  const t = useT();
  const { host } = new URL(to);
  if (state === "gone")
    return (
      <NotHere
        title={t("moved.title", "This application now runs on {host}", { host })}
        text={t("moved.text", "It moved there from this browser, with everything in it.")}
      >
        <Button size="sm" onClick={() => go(href)}>
          {t("moved.open", "Open It There")}
        </Button>
      </NotHere>
    );
  return (
    <NotHere
      title={
        state === "taking"
          ? t("moved.coming", "This application is on its way from {host}", { host })
          : t("moved.title", "This application now runs on {host}", { host })
      }
      text={t(
        "moved.opening",
        "It moved, but {host} has not answered that it is ready. Reload this page to ask again.",
        { host },
      )}
    >
      <Button size="sm" onClick={() => location.reload()}>
        {t("moved.reload", "Reload")}
      </Button>
    </NotHere>
  );
}

/** A browser took the application from this server. */
export class Taken extends Error {
  constructor(readonly away: Away) {
    super(`The application is offline in ${away.to}`);
  }
}

export function TakenAway({
  away,
  place = moving,
  reload = () => location.reload(),
}: {
  away: Away;
  place?: Pick<typeof moving, "isOurs" | "linkHere" | "takeBack">;
  reload?: () => void;
}) {
  const t = useT();
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ours = place.isOurs(away);
  const values = { place: away.to, date: moment(away.at), name: away.by ?? "" };
  const takeBack = async () => {
    setBusy(true);
    setError("");
    try {
      await place.takeBack();
      return reload();
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  return (
    <NotHere
      title={t("taken.title", "This application is offline in {place}", values)}
      text={
        <>
          <span className="block">
            {t(
              "taken.text",
              "{name} took it there on {date}, and has it until it is brought back.",
              values,
            )}
          </span>
          {asked ? (
            <span className="mt-2 block">
              {t(
                "taken.confirm",
                "Take it back? It opens here as it was on {date}. What was done in {place} since then does not come here any more: it stays there, as an application of its own.",
                values,
              )}
            </span>
          ) : ours ? null : (
            <span className="block">
              {t(
                "taken.there",
                "To bring it back with what was done there, open it in that browser.",
              )}
            </span>
          )}
          <Failed error={error} />
        </>
      }
    >
      {asked ? (
        <>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void takeBack()}>
            {t("taken.yes", "Take Back the Copy")}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsked(false)}>
            {t("taken.no", "Leave It There")}
          </Button>
        </>
      ) : (
        <>
          {ours ? (
            <Button size="sm" onClick={() => go(place.linkHere())}>
              {t("taken.open", "Open It in This Browser")}
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => setAsked(true)}>
            {t("taken.back", "Take Back…")}
          </Button>
        </>
      )}
    </NotHere>
  );
}
