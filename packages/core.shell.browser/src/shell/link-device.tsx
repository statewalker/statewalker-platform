// Linking another device to a person's name (the Link a device prototype), both sides: the device
// that opens the name already shows a link, the new one opens it, both show the same six digits, and
// the person says yes on both. Every way it can fail says that nothing was shared.

import { deviceLink } from "@statewalker/core.sdk/access/sign-in";
import { Alert, AlertDescription, Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { useEffect, useRef, useState } from "react";
import type {
  DeviceLinkState,
  LinkSide,
  PendingLink,
  person,
  SignedIn,
} from "../connection/index.js";
import { CopyValue } from "./copy-value.js";
import { QrCode } from "./qr-code.js";
import { useT } from "./workbench.js";

type Person = typeof person;
const POLL_MS = 1_500;
const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

const over = (state?: DeviceLinkState) =>
  !!state && state.state !== "waiting" && state.state !== "comparing";

/** Follows a link until it ends: asked again every `every` ms, and set at once by an answer. A
 * request that fails is asked again: the link has its own time limit. */
function useLinkState(
  side: LinkSide | undefined,
  ask: Person["linkState"],
  every: number,
): [DeviceLinkState | undefined, (state: DeviceLinkState) => void] {
  const [state, setState] = useState<DeviceLinkState>();
  const going = !!side && !over(state);
  useEffect(() => {
    if (!side || !going) return;
    let shown = true;
    const timer = setInterval(() => {
      ask(side).then(
        // one asked before an answer may come after it: a link that ended stays so
        (next) => shown && setState((now) => (over(now) ? now : next)),
        // 410: the link was replaced by another
        (e) => shown && e?.status === 410 && setState({ state: "expired" }),
      );
    }, every);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [side, going, ask, every]);
  return [state, setState];
}

/** What a link that ended without a device says, on both sides. */
function useEnding() {
  const t = useT();
  return (state: DeviceLinkState["state"]) =>
    ({
      declined: t("device.declined", "Not linked: one of the devices said no. Nothing was shared."),
      taken: t(
        "device.taken",
        "Not linked: another device opened the link too, so it was closed. Nothing was shared.",
      ),
      expired: t("device.expired", "Not linked: the link no longer works. Nothing was shared."),
      waiting: "",
      comparing: "",
      linked: "",
    })[state];
}

/** The digits, and the question about them; once this side said yes, what it waits for. */
function Compare({
  state,
  about,
  busy,
  answer,
}: {
  state: DeviceLinkState;
  about: string;
  busy: boolean;
  answer(yes: boolean): void;
}) {
  const t = useT();
  return (
    <div className="grid gap-3">
      <p>{about}</p>
      <p
        className="text-center font-mono text-3xl tracking-widest"
        role="status"
        aria-label={t("device.code", "Code: {code}", { code: state.code ?? "" })}
      >
        {state.code}
      </p>
      {state.confirmed ? (
        <p className="text-muted-foreground">
          {t("device.other", "Now say yes on the other device.")}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => answer(true)}>
            {t("device.yes", "Yes, the Same Code")}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => answer(false)}>
            {t("device.no", "No")}
          </Button>
        </div>
      )}
    </div>
  );
}

export interface LinkDeviceProps {
  who: Pick<Person, "startLink" | "linkState" | "answerLink">;
  /** A device was added. */
  onLinked(): void;
  onClose(): void;
  every?: number;
}

/** On the device that opens the name: the link, then the digits. */
export function LinkDevice({ who, onLinked, onClose, every = POLL_MS }: LinkDeviceProps) {
  const t = useT();
  const ending = useEnding();
  const [made, setMade] = useState<Awaited<ReturnType<Person["startLink"]>>>();
  const [state, setState] = useLinkState(made, who.linkState, every);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const start = async () => {
    setError("");
    try {
      setMade(await who.startLink());
      setState({ state: "waiting" });
    } catch (e) {
      setError(messageOf(e));
    }
  };
  // one link per opening of this panel, also where React runs an effect twice
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void start();
  }, []);
  const linked = state?.state === "linked";
  useEffect(() => {
    if (linked) onLinked();
  }, [linked]);
  const answer = async (yes: boolean) => {
    if (!made) return;
    setBusy(true);
    setError("");
    try {
      setState(await who.answerLink(made, yes, state?.device?.key));
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(false);
  };
  const failed = state && ending(state.state);
  const page = new URL(location.pathname, location.href);
  const link = made && deviceLink(page, made.name, made.link);
  const device = state?.device?.label || t("device.unnamed", "A device");
  return (
    <div className="grid w-full gap-3" data-link-device={state?.state}>
      {error || failed ? (
        <Alert variant="destructive">
          <Icon name="alert" />
          <AlertDescription>{error || failed}</AlertDescription>
        </Alert>
      ) : null}
      {state?.state === "waiting" && link ? (
        <>
          <p>
            {t(
              "device.show",
              "Scan this with the other device, or open the link there. It works once, for 10 minutes. Do not send it to anybody.",
            )}
          </p>
          <QrCode text={link} label={t("device.qr", "The link as a QR code")} />
          <CopyValue
            text={link}
            label={t("device.link", "the link")}
            words={{ copy: t("device.copy", "Copy"), copied: t("device.copied", "Copied") }}
          />
        </>
      ) : null}
      {state?.state === "comparing" ? (
        <Compare
          state={state}
          busy={busy}
          answer={answer}
          about={t(
            "device.keeper",
            "{device} opened the link. Does it show this code? If you say yes, it can do everything you can.",
            { device },
          )}
        />
      ) : null}
      {linked ? (
        <p role="status">{t("device.linked", "Linked. The new device is signed in as you.")}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {failed || (error && !made) ? (
          <Button size="sm" onClick={() => void start()}>
            {t("device.again", "Make a New Link")}
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={onClose}>
          {linked ? t("device.done", "Done") : t("device.close", "Close")}
        </Button>
      </div>
    </div>
  );
}

export interface NewDeviceProps {
  /** What the page was opened with; none when it goes on with `resumed`. */
  given: { name: string; link?: string };
  /** The link this browser opened before its page was loaded again. */
  resumed?: PendingLink;
  /** Who is signed in in this browser already. */
  current?: SignedIn;
  who: Pick<Person, "openLink" | "linkState" | "answerLink" | "finishLink" | "leaveLink">;
  onSignedIn(signed: SignedIn): void;
  every?: number;
}

/** On the new device, in place of the sign-in: what the link does, the digits, then the page. */
export function NewDevice({
  given,
  resumed,
  current,
  who,
  onSignedIn,
  every = POLL_MS,
}: NewDeviceProps) {
  const t = useT();
  const ending = useEnding();
  const [side, setSide] = useState(resumed);
  const [state, setState] = useLinkState(side, who.linkState, every);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // the host refused the link; without its word (it is away) the same link can be tried again
  const [dead, setDead] = useState(false);
  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    setError("");
    await what().catch((e) => {
      setError(messageOf(e));
      setDead(e?.status !== undefined);
    });
    setBusy(false);
  };
  const open = () =>
    run(async () => {
      const { name, link = "" } = given;
      const opened = await who.openLink({ name, link });
      setSide(opened);
      setState(await who.linkState(opened));
    });
  const linked = state?.state === "linked";
  const finish = () =>
    run(async () => {
      if (side) onSignedIn(await who.finishLink(side));
    });
  useEffect(() => {
    if (linked) void finish();
  }, [linked]);
  const failed = state && ending(state.state);
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="grid w-full max-w-sm gap-4 text-sm">
        <h1 className="text-xl font-semibold">
          {t("device.title", "Sign in as {name}", { name: given.name })}
        </h1>
        {error || failed ? (
          <Alert variant="destructive">
            <Icon name="alert" />
            <AlertDescription>
              {error || failed}{" "}
              {failed && !error
                ? t("device.askAgain", "Make a new link on your other device.")
                : null}
            </AlertDescription>
          </Alert>
        ) : null}
        {side || dead ? null : (
          <>
            <p>
              {t(
                "device.intro",
                "This adds the browser you are using to the devices of {name}. Go on only if you made the link yourself, on a browser that only you use.",
                { name: given.name },
              )}
            </p>
            {current && current.name !== given.name ? (
              <p>
                {t(
                  "signIn.replaces",
                  "You are signed in as {name} here. If you continue, this browser signs in as {other} instead, and {name} needs a new link to come back.",
                  { name: current.name, other: given.name },
                )}
              </p>
            ) : null}
            <Button disabled={busy} onClick={() => void open()}>
              {t("signIn.continue", "Continue")}
            </Button>
          </>
        )}
        {state?.state === "comparing" && side ? (
          <Compare
            state={state}
            busy={busy}
            about={t("device.mover", "Does your other device show the same code?")}
            answer={(yes) => void run(async () => setState(await who.answerLink(side, yes)))}
          />
        ) : null}
        {linked && error ? (
          <Button disabled={busy} onClick={() => void finish()}>
            {t("link.retry", "Try again")}
          </Button>
        ) : null}
        {current ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (side) void who.leaveLink(side);
              onSignedIn(current);
            }}
          >
            {t("signIn.stay", "Stay signed in as {name}", { name: current.name })}
          </Button>
        ) : null}
      </div>
    </main>
  );
}
