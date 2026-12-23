// "You" (the My identity prototype), a group of the settings dialog: the name this browser signs in
// with, and signing it out. The workbench's `you` view, which has no data: the key is this
// browser's, and nothing of it is the runtime's to know.

import { Alert, AlertDescription, Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { useEffect, useState } from "react";
import { needsNoLogin, person } from "../connection/index.js";
import { useT } from "./workbench.js";

export interface YouSettingsProps {
  /** Whether nobody signs in on this page's host. */
  open?: () => Promise<boolean>;
  who?: Pick<typeof person, "name" | "forget">;
  /** What follows a sign-out: the page starts again, at its sign-in. */
  restart?: () => void;
}

export function YouSettings({
  open = needsNoLogin,
  who = person,
  restart = () => location.reload(),
}: YouSettingsProps) {
  const t = useT();
  // null: nobody signs in here
  const [name, setName] = useState<string | null>();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let shown = true;
    const read = async () => ((await open()) ? null : ((await who.name()) ?? null));
    read().then(
      (n) => shown && setName(n),
      (e) => shown && setError(String((e as Error)?.message ?? e)),
    );
    return () => {
      shown = false;
    };
  }, [open, who]);

  const signOut = async () => {
    try {
      await who.forget();
      restart();
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    }
  };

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
          {asking ? (
            <Alert variant="destructive">
              <Icon name="alert" />
              <AlertDescription>
                {t(
                  "you.out.warning",
                  "This deletes the only key to “{name}”. To use the name again, you need a recovery link from the person who runs this server. Your files stay on the server, but workspaces that others shared with you must be shared with you again.",
                  { name },
                )}
                <span className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="destructive" onClick={signOut}>
                    {t("you.out.confirm", "Delete the Key and Sign Out")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
                    {t("you.out.cancel", "Stay Signed In")}
                  </Button>
                </span>
              </AlertDescription>
            </Alert>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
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
