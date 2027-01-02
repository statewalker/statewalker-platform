// "You" (the My identity prototype), a group of the settings dialog: the name this browser signs in
// with, the devices that open it (the Link a device prototype), and signing out. The workbench's `you` view, which has no data: the key is this
// browser's, and nothing of it is the runtime's to know.

import { Alert, AlertDescription, Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { useEffect, useState } from "react";
import {
  isOnlyWay,
  isVisitor,
  needsNoLogin,
  type PersonDevice,
  person,
  visitorAdded,
  type Ways,
} from "../connection/index.js";
import { LinkDevice, type LinkDeviceProps } from "./link-device.js";
import { passkeyMessage } from "./passkey-message.js";
import { useT } from "./workbench.js";

export interface YouSettingsProps {
  /** Whether nobody signs in on this page's host. */
  open?: () => Promise<boolean>;
  who?: Pick<
    typeof person,
    | "name"
    | "forget"
    | "ways"
    | "removeDevice"
    | "hasPasskeys"
    | "addPasskey"
    | "removePasskey"
    | "openWithPasskey"
  > &
    LinkDeviceProps["who"];
  /** What follows a sign-out: the page starts again, at its sign-in. */
  restart?: () => void;
  /** Whether they came by themselves: signing in as somebody then adds what they made here. */
  visiting?: () => boolean;
}

const when = (ms: number) =>
  new Date(ms).toLocaleString(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function YouSettings({
  open = needsNoLogin,
  who = person,
  restart = () => location.reload(),
  visiting = isVisitor,
}: YouSettingsProps) {
  const t = useT();
  // null: nobody signs in here
  const [name, setName] = useState<string | null>();
  const [ways, setWays] = useState<Ways>();
  // what the person is asked to confirm: signing out, or removing a device (its key) or a passkey
  const [asking, setAsking] = useState("");
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let shown = true;
    const read = async () => ((await open()) ? null : ((await who.name()) ?? null));
    read()
      .then(async (n) => {
        if (!shown) return;
        setName(n);
        const found = n ? await who.ways() : undefined;
        if (shown) setWays(found);
      })
      .catch((e) => shown && setError(passkeyMessage(t, e)));
    return () => {
      shown = false;
    };
  }, [open, who]);

  const signOut = async () => {
    try {
      await who.forget();
      restart();
    } catch (e) {
      setError(passkeyMessage(t, e));
    }
  };
  /** Signs in as somebody they are here already, who gets what was made in this browser. */
  const joinMe = async () => {
    setError("");
    try {
      visitorAdded((await who.openWithPasskey()).added);
      restart();
    } catch (e) {
      setError(passkeyMessage(t, e));
    }
  };
  /** Changes what opens the name, and shows what does now. */
  const change = async (how: () => Promise<Ways>) => {
    setError("");
    try {
      setWays(await how());
    } catch (e) {
      setError(passkeyMessage(t, e));
    }
    setAsking("");
  };
  const refresh = () =>
    void who.ways().then(setWays, (e: unknown) => setError(passkeyMessage(t, e)));
  const { devices, passkeys = [] } = ways ?? {};
  const last = !ways || isOnlyWay(ways);
  // the other devices leave a passkey as the way back here, when there is no such device
  const byPasskey = !last && isOnlyWay({ devices: devices ?? [], passkeys: [] });
  const nameOf = (d: PersonDevice) => d.label || t("device.unnamed", "A device");

  return (
    <div className="grid justify-items-start gap-2 text-sm">
      {name === undefined ? null : name === null ? (
        <p className="text-muted-foreground">
          {t("you.nobody", "Nobody signs in here: whoever opens this page uses it as its owner.")}
        </p>
      ) : (
        <>
          <p>
            {t("you.name", "Signed in as")} <strong>{name}</strong>
          </p>
          <p className="text-muted-foreground">
            {t(
              "you.key",
              "Others see this name. A key kept in this browser opens it, without a password. The name cannot be changed.",
            )}
          </p>
          {devices ? (
            <>
              <h3 className="mt-2 font-medium">{t("you.devices", "Your devices")}</h3>
              <ul className="grid w-full gap-2">
                {devices.map((d) => (
                  <li key={d.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="min-w-0 flex-1">
                      <span className="block">
                        {nameOf(d)}
                        {d.here ? (
                          <span className="text-muted-foreground">
                            {" "}
                            {t("you.device.here", "(this browser)")}
                          </span>
                        ) : null}
                      </span>
                      {d.seen || d.added ? (
                        <span className="block text-xs text-muted-foreground">
                          {d.seen
                            ? t("you.device.seen", "Last sign-in: {when}", { when: when(d.seen) })
                            : t("you.device.added", "Added: {when}", { when: when(d.added ?? 0) })}
                        </span>
                      ) : null}
                    </span>
                    {d.here ? null : (
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={t("you.device.removeNamed", "Remove {device}", {
                          device: nameOf(d),
                        })}
                        onClick={() => setAsking(d.key)}
                      >
                        {t("you.device.remove", "Remove…")}
                      </Button>
                    )}
                    {asking === d.key ? (
                      <Alert variant="destructive" className="basis-full">
                        <Icon name="alert" />
                        <AlertDescription>
                          {t(
                            "you.device.warning",
                            "“{device}” can no longer sign in as you. If it is open now, it may stay so for up to an hour.",
                            { device: nameOf(d) },
                          )}
                          <span className="mt-2 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => void change(() => who.removeDevice(d.key))}
                            >
                              {t("you.device.confirm", "Remove the Device")}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => setAsking("")}>
                              {t("you.device.keep", "Keep It")}
                            </Button>
                          </span>
                        </AlertDescription>
                      </Alert>
                    ) : null}
                  </li>
                ))}
              </ul>
              {last && !linking ? (
                <p className="text-muted-foreground">
                  {t(
                    "you.onlyKey",
                    "Only this browser opens “{name}”. Link a second device or add a passkey, so that you can come back if this one is lost or its data is cleared.",
                    { name },
                  )}
                </p>
              ) : null}
              {visiting() && last && who.hasPasskeys() ? (
                <>
                  <p className="text-muted-foreground">
                    {t(
                      "you.join",
                      "If you already have another name on this server, sign in with its passkey: the applications you made here are added to it, and “{name}” ends.",
                      { name },
                    )}
                  </p>
                  <Button size="sm" variant="outline" onClick={() => void joinMe()}>
                    {t("you.join.do", "Sign In with a Passkey")}
                  </Button>
                </>
              ) : null}
              {linking ? (
                <LinkDevice who={who} onLinked={refresh} onClose={() => setLinking(false)} />
              ) : (
                <Button size="sm" variant="outline" onClick={() => setLinking(true)}>
                  {t("you.device.link", "Link a Device…")}
                </Button>
              )}
              {passkeys.length || who.hasPasskeys() ? (
                <Passkeys
                  {...{ name, passkeys, asking, setAsking, when }}
                  add={who.hasPasskeys() ? () => change(() => who.addPasskey()) : undefined}
                  remove={(id) => change(() => who.removePasskey(id))}
                />
              ) : null}
            </>
          ) : null}
          {asking === "out" ? (
            <Alert variant="destructive">
              <Icon name="alert" />
              <AlertDescription>
                {last
                  ? t(
                      "you.out.warning",
                      "This deletes the only key to “{name}”. To use the name again, you need a recovery link from the person who runs this server. Your files and what others shared with you stay on the server.",
                      { name },
                    )
                  : byPasskey
                    ? t(
                        "you.out.passkey",
                        "This browser leaves your devices. To use “{name}” again, sign in with your passkey.",
                        { name },
                      )
                    : t(
                        "you.out.linked",
                        "This browser leaves your devices. To use “{name}” here again, link it from another of your devices.",
                        { name },
                      )}
                <span className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="destructive" onClick={signOut}>
                    {last
                      ? t("you.out.confirm", "Delete the Key and Sign Out")
                      : t("you.out.yes", "Sign Out")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setAsking("")}>
                    {t("you.out.cancel", "Stay Signed In")}
                  </Button>
                </span>
              </AlertDescription>
            </Alert>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                refresh();
                setAsking("out");
              }}
            >
              {t("you.out", "Sign Out of This Browser…")}
            </Button>
          )}
        </>
      )}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The passkeys that open the name in a new browser: adding one, and removing one once confirmed. */
function Passkeys({
  name,
  passkeys,
  asking,
  setAsking,
  when,
  add,
  remove,
}: {
  name: string;
  passkeys: Ways["passkeys"];
  asking: string;
  setAsking(what: string): void;
  when(ms: number): string;
  /** None where this browser has no passkeys. */
  add?: () => Promise<void>;
  remove(id: string): Promise<void>;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h3 className="mt-2 font-medium">{t("you.passkeys", "Your passkeys")}</h3>
      <p className="text-muted-foreground">
        {t(
          "you.passkeys.about",
          "A passkey signs you in on a new browser, without an invite or another device. Your phone or password manager keeps it.",
        )}
      </p>
      {passkeys.length ? (
        <ul className="grid w-full gap-2">
          {passkeys.map((p) => {
            const from = p.label || t("device.unnamed", "A device");
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1">
                  <span className="block">
                    {t("you.passkey.from", "Added in {device}", { device: from })}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {p.used
                      ? t("you.passkey.used", "Last used: {when}", { when: when(p.used) })
                      : t("you.device.added", "Added: {when}", { when: when(p.added) })}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t("you.passkey.removeNamed", "Remove the passkey added in {device}", {
                    device: from,
                  })}
                  onClick={() => setAsking(p.id)}
                >
                  {t("you.device.remove", "Remove…")}
                </Button>
                {asking === p.id ? (
                  <Alert variant="destructive" className="basis-full">
                    <Icon name="alert" />
                    <AlertDescription>
                      {t(
                        "you.passkey.warning",
                        "This passkey will no longer open “{name}”. Browsers it let in stay signed in. Delete it in your password manager too.",
                        { name },
                      )}
                      <span className="mt-2 flex flex-wrap gap-2">
                        <Button size="sm" variant="destructive" onClick={() => void remove(p.id)}>
                          {t("you.passkey.confirm", "Remove the Passkey")}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setAsking("")}>
                          {t("you.device.keep", "Keep It")}
                        </Button>
                      </span>
                    </AlertDescription>
                  </Alert>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {add ? (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await add();
            setBusy(false);
          }}
        >
          {t("you.passkey.add", "Add a Passkey…")}
        </Button>
      ) : null}
    </>
  );
}
