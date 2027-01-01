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
import type { Invitation, SignedIn } from "../connection/index.js";
import { passkeyMessage } from "./passkey-message.js";
import { useT } from "./workbench.js";

export interface SignInProps {
  /** The invite the page was opened with. */
  invited?: { name: string; invite: string };
  /** Who is signed in in this browser already, when the invite gives another name. */
  current?: SignedIn;
  /** The name whose key this browser holds and the host no longer accepts. */
  refused?: string;
  /** What the invite gives, when the host says it. */
  invitation?: Invitation;
  /** Why the link the page was opened with works no more. */
  ended?: string;
  /** Says no to an invite to a workspace. */
  decline?(invite: string): Promise<void>;
  enroll(invite: { name: string; invite: string }): Promise<SignedIn>;
  /** Signs in with a passkey; none where this browser has none. */
  passkey?(): Promise<SignedIn>;
  onSignedIn(signed: SignedIn): void;
}

export function SignIn({
  invited,
  invitation,
  ended,
  current,
  refused,
  enroll,
  decline,
  passkey,
  onSignedIn,
}: SignInProps) {
  const t = useT();
  const over =
    invitation && invitation.state !== "waiting"
      ? {
          accepted: t("signIn.used", "This invite has been used. Ask for a new one."),
          declined: t("signIn.wasDeclined", "This invite was declined. Ask for a new one."),
          expired: t("signIn.expired", "This invite has expired. Ask for a new one."),
          cancelled: t("signIn.cancelled", "This invite was cancelled. Ask for a new one."),
        }[invitation.state]
      : ended;
  const [invite, setInvite] = useState(over ? undefined : invited);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(over);
  const [declined, setDeclined] = useState(false);
  /** The workspace it opens; not the one of another link pasted since. */
  const to = invite && invite === invited && invitation?.runtime ? invitation : undefined;
  const refuse = async () => {
    if (!invite || !decline) return;
    setBusy(true);
    try {
      await decline(invite.invite);
      setDeclined(true);
      setInvite(undefined);
      setError(undefined);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    }
    setBusy(false);
  };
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
  const usePasskey = async () => {
    if (!passkey) return;
    setBusy(true);
    setError(undefined);
    try {
      onSignedIn(await passkey());
    } catch (e) {
      setError(passkeyMessage(t, e));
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
            : declined
              ? t("signIn.declined", "You declined the invite")
              : t("signIn.title", "Sign in")}
        </h1>
        {to ? (
          <p className="text-sm">
            {t(
              `signIn.to.${to.level}`,
              {
                read: "{by} invites you to the workspace “{workspace}”. You will be able to read it.",
                write:
                  "{by} invites you to the workspace “{workspace}”. You will be able to read and change it.",
                admin:
                  "{by} invites you to the workspace “{workspace}”, as one of its owners. You will be able to change it and to choose who else can open it.",
              }[to.level ?? "read"],
              { by: to.by, workspace: to.runtime },
            )}
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">
          {invite
            ? t(
                "signIn.invited",
                "There is no password. This browser keeps a key that signs you in, so use a browser that only you use.",
              )
            : refused
              ? t(
                  "signIn.refused",
                  "This browser's key no longer opens “{name}”. Ask the person who runs this application for a new invite link. Or link this browser from another of your devices, in Settings > You.",
                  { name: refused },
                )
              : t(
                  "signIn.needInvite",
                  "You need an invite. Ask the person who runs this application for a link, and open it in this browser.",
                )}
        </p>
        {invite && current ? (
          <p className="text-sm">
            {t(
              "signIn.replaces",
              "You are signed in as {name} here. If you continue, this browser signs in as {other} instead, and {name} needs a new link to come back.",
              { name: current.name, other: invite.name },
            )}
          </p>
        ) : null}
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
          {to ? t("signIn.join", "Join") : t("signIn.continue", "Continue")}
        </Button>
        {passkey && !invite ? (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void usePasskey()}>
            {t("signIn.passkey", "Sign In with a Passkey")}
          </Button>
        ) : null}
        {to && decline ? (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void refuse()}>
            {t("signIn.decline", "Decline")}
          </Button>
        ) : null}
        {current ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onSignedIn(current)}
          >
            {t("signIn.stay", "Stay signed in as {name}", { name: current.name })}
          </Button>
        ) : null}
      </form>
    </main>
  );
}
