// "You" (the My identity prototype), a group of the settings dialog: the name this browser signs in
// with, the devices that open it (the Link a device prototype), and signing out. The workbench's `you` view, which has no data: the key is this
// browser's, and nothing of it is the runtime's to know.

import { Alert, AlertDescription, Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { useEffect, useState } from "react";
import { needsNoLogin, type PersonDevice, person } from "../connection/index.js";
import { LinkDevice, type LinkDeviceProps } from "./link-device.js";
import { useT } from "./workbench.js";

export interface YouSettingsProps {
  /** Whether nobody signs in on this page's host. */
  open?: () => Promise<boolean>;
  who?: Pick<typeof person, "name" | "forget" | "devices" | "removeDevice"> &
    LinkDeviceProps["who"];
  /** What follows a sign-out: the page starts again, at its sign-in. */
  restart?: () => void;
}

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);
const when = (ms: number) =>
  new Date(ms).toLocaleString(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function YouSettings({
  open = needsNoLogin,
  who = person,
  restart = () => location.reload(),
}: YouSettingsProps) {
  const t = useT();
  // null: nobody signs in here
  const [name, setName] = useState<string | null>();
  const [devices, setDevices] = useState<PersonDevice[]>();
  // what the person is asked to confirm: signing out, or removing a device (its key)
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
        const found = n ? await who.devices() : undefined;
        if (shown) setDevices(found);
      })
      .catch((e) => shown && setError(messageOf(e)));
    return () => {
      shown = false;
    };
  }, [open, who]);

  const signOut = async () => {
    try {
      await who.forget();
      restart();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const remove = async (key: string) => {
    setError("");
    try {
      setDevices(await who.removeDevice(key));
    } catch (e) {
      setError(messageOf(e));
    }
    setAsking("");
  };
  const refresh = () => void who.devices().then(setDevices, (e: unknown) => setError(messageOf(e)));
  // another way in: a device that signed in since it was added (or was there before the host kept
  // when), not one whose link never came to its end
  const last = !devices?.some((d) => !d.here && (d.seen || !d.added));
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
                              onClick={() => void remove(d.key)}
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
              {linking ? (
                <LinkDevice who={who} onLinked={refresh} onClose={() => setLinking(false)} />
              ) : (
                <Button size="sm" variant="outline" onClick={() => setLinking(true)}>
                  {t("you.device.link", "Link a Device…")}
                </Button>
              )}
            </>
          ) : null}
          {asking === "out" ? (
            <Alert variant="destructive">
              <Icon name="alert" />
              <AlertDescription>
                {last
                  ? t(
                      "you.out.warning",
                      "This deletes the only key to “{name}”. To use the name again, you need a recovery link from the person who runs this server. Your files stay on the server, but workspaces that others shared with you must be shared with you again.",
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
