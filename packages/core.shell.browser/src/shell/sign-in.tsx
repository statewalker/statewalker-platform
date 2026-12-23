// The page before anybody is signed in, on a host where people sign in with their key
// (../connection/person.ts): someone who opens an invite sees the name it gives and continues;
// anyone else is told that they need one, and may paste its link. There is no password.

import { inviteIn } from "@statewalker/core.sdk/access/sign-in";
import {
  Alert,
  AlertDescription,
  Button,
  Icon,
  Input,
  Label,
} from "@statewalker/core.ui.view-shadcn";
import { useState } from "react";
import type { SignedIn } from "../connection/index.js";
import { useT } from "./workbench.js";

export interface SignInProps {
  /** The invite the page was opened with. */
  invited?: { name: string; invite: string };
  /** The name whose key this browser holds and the host no longer accepts. */
  refused?: string;
  enroll(invite: { name: string; invite: string }): Promise<SignedIn>;
  onSignedIn(signed: SignedIn): void;
}

export function SignIn({ invited, refused, enroll, onSignedIn }: SignInProps) {
  const t = useT();
  const [invite, setInvite] = useState(invited);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const join = async (given: { name: string; invite: string }) => {
    setBusy(true);
    setError(undefined);
    try {
      onSignedIn(await enroll(given));
    } catch (e) {
      setInvite(undefined); // another link may work
      setError(String((e as Error)?.message ?? e));
      setBusy(false);
    }
  };
  const paste = () => {
    const found = inviteIn(link);
    if (found) void join(found);
    else setError(t("signIn.notInvite", "That is not an invite link. Copy the whole link."));
  };
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <form
        className="grid w-full max-w-sm gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          if (invite) void join(invite);
          else paste();
        }}
      >
        <h1 className="text-xl font-semibold">
          {invite
            ? t("signIn.welcome", "Welcome, {name}", { name: invite.name })
            : t("signIn.title", "Sign in")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {invite
            ? t(
                "signIn.invited",
                "There is no password. This browser keeps a key that signs you in, so use a browser that only you use.",
              )
            : refused
              ? t(
                  "signIn.refused",
                  "This browser's key no longer opens “{name}”. Ask the person who runs this application for a new invite link.",
                  { name: refused },
                )
              : t(
                  "signIn.needInvite",
                  "You need an invite. Ask the person who runs this application for a link, and open it in this browser.",
                )}
        </p>
        {error ? (
          <Alert variant="destructive">
            <Icon name="alert" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {invite ? null : (
          <div className="grid gap-1.5">
            <Label htmlFor="sign-in-link">{t("signIn.link", "Invite link")}</Label>
            <Input
              id="sign-in-link"
              autoComplete="off"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </div>
        )}
        <Button type="submit" disabled={busy || (!invite && !link.trim())}>
          {t("signIn.continue", "Continue")}
        </Button>
      </form>
    </main>
  );
}
