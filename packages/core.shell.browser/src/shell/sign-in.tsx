// The page before anybody is signed in, on a host where people sign in with their key
// (../connection/person.ts): someone who opens an invite sees the name it gives, and makes a passkey
// as they take it, or goes on without one; anyone else signs in with a passkey, or pastes the link
// of an invite. On a new host that nobody has come to, whoever opens the page takes a name and keeps
// it. On an open host, whoever opens the page may start at once, without an invite. There is no
// password.

import { inviteIn, isUserName } from "@statewalker/core.sdk/access/sign-in";
import {
  Alert,
  AlertDescription,
  Button,
  Icon,
  Input,
  Label,
} from "@statewalker/core.ui.view-shadcn";
import { useState } from "react";
import { type Invitation, PasskeyError, type SignedIn } from "../connection/index.js";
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
  /** Takes a name as the first person of a new host; none once somebody has come. */
  setUp?(name: string): Promise<SignedIn>;
  /** Starts without an invite; none where the host lets nobody in so. */
  start?(): Promise<SignedIn>;
  /** Starts in this browser, without the server; none where that can't be. */
  startHere?(): void;
  enroll(invite: { name: string; invite: string }): Promise<SignedIn>;
  /** Signs in with a passkey; none where this browser has none. */
  passkey?(): Promise<SignedIn>;
  /** Makes a passkey for the name just taken; none where this browser has none. */
  addPasskey?(): Promise<unknown>;
  onSignedIn(signed: SignedIn): void;
}

export function SignIn({
  invited,
  invitation,
  ended,
  current,
  refused,
  setUp,
  start,
  startHere,
  enroll,
  decline,
  passkey,
  addPasskey,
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
  /** Whether they asked to paste an invite, on a host that needs none. */
  const [pasting, setPasting] = useState(false);
  /** Whether the server still waits for its first person, and the name they choose. */
  const [first, setFirst] = useState(!!setUp);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(over);
  const [declined, setDeclined] = useState(false);
  /** Who took the invite, while the passkey they asked for is not made. */
  const [joined, setJoined] = useState<SignedIn>();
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
  /** Takes the invite; undefined, with the reason shown, when it did not work. */
  const join = async (given: { name: string; invite: string }): Promise<SignedIn | undefined> => {
    setBusy(true);
    setError(undefined);
    try {
      return await enroll(given);
    } catch (e) {
      setInvite(undefined); // another link may work
      setError(String((e as Error)?.message ?? e));
      setBusy(false);
      return undefined;
    }
  };
  const enter = async (given: { name: string; invite: string }) => {
    const signed = await join(given);
    if (signed) onSignedIn(signed);
  };
  /** The name first, then its passkey: one that is not made costs nobody their invite. */
  const enterWithPasskey = async () => {
    const signed = joined ?? (await (first ? begin() : invite && join(invite)));
    if (signed) await withPasskey(signed);
  };
  /** The first person takes the name they chose; undefined, with the reason shown, when not. */
  const begin = async (): Promise<SignedIn | undefined> => {
    const name = chosen.trim().toLowerCase();
    if (!setUp || !isUserName(name)) {
      setError(
        t("setUp.badName", "A name has 1 to 64 lowercase letters, digits and hyphens, no spaces."),
      );
      return undefined;
    }
    setBusy(true);
    setError(undefined);
    try {
      return await setUp(name);
    } catch (e) {
      // somebody else came first: only an invite opens it now
      if ((e as { status?: number }).status === 409) setFirst(false);
      setError(String((e as Error)?.message ?? e));
      setBusy(false);
      return undefined;
    }
  };
  const beginWithout = async () => {
    const signed = await begin();
    if (signed) onSignedIn(signed);
  };
  const withPasskey = async (signed: SignedIn) => {
    if (!addPasskey) return onSignedIn(signed);
    setBusy(true);
    setError(undefined);
    try {
      await addPasskey();
    } catch (e) {
      if (!(e instanceof PasskeyError && e.reason === "known")) {
        setJoined(signed);
        setError(passkeyMessage(t, e));
        setBusy(false);
        return;
      }
    }
    onSignedIn(signed);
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
  const startNow = async () => {
    if (!start) return;
    setBusy(true);
    setError(undefined);
    try {
      onSignedIn(await start());
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      setBusy(false);
    }
  };
  const paste = () => {
    const found = inviteIn(link);
    if (found && addPasskey) {
      setError(undefined);
      setInvite(found);
    } else if (found) void enter(found);
    else setError(t("signIn.notInvite", "That is not an invite link. Copy the whole link."));
  };
  const inBrowser = startHere ? (
    <Button
      type="button"
      variant={first ? "ghost" : "default"}
      disabled={busy}
      onClick={() => {
        // asked in the click: some browsers ask the person
        void navigator.storage?.persist?.().catch(() => false);
        startHere();
      }}
    >
      {t("start.here", "Start in This Browser")}
    </Button>
  ) : null;
  if (first && !joined)
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <form
          className="grid w-full max-w-sm gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void enterWithPasskey();
          }}
        >
          <h1 className="text-xl font-semibold">{t("setUp.title", "Set up this server")}</h1>
          <p className="text-sm text-muted-foreground">
            {t(
              "setUp.about",
              "You are the first one here, so you become its keeper: you invite the others, in Settings > People. There is no password: this browser keeps a key that signs you in, so use a browser that only you use.",
            )}
          </p>
          {error ? (
            <Alert variant="destructive">
              <Icon name="alert" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor="set-up-name">{t("setUp.name", "Your name")}</Label>
            <Input
              id="set-up-name"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={chosen}
              onChange={(e) => setChosen(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                "setUp.nameHelp",
                "Others see it, and it cannot be changed. Lowercase letters, digits and hyphens.",
              )}
            </p>
          </div>
          <Button type="submit" disabled={busy || !chosen.trim()}>
            {addPasskey ? t("signIn.create", "Create a Passkey") : t("signIn.continue", "Continue")}
          </Button>
          {addPasskey ? (
            <>
              <p className="text-xs text-muted-foreground">
                {t(
                  "setUp.passkey",
                  "A passkey lets you in on your other devices, and here again if this browser loses its key.",
                )}
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !chosen.trim()}
                onClick={() => void beginWithout()}
              >
                {t("signIn.without", "Continue without a Passkey")}
              </Button>
            </>
          ) : null}
          {inBrowser}
        </form>
      </main>
    );
  const signInWithPasskey =
    passkey && !invite ? (
      <Button type="button" disabled={busy} onClick={() => void usePasskey()}>
        {t("signIn.passkey", "Sign In with a Passkey")}
      </Button>
    ) : null;
  if (joined)
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="grid w-full max-w-sm gap-4">
          <h1 className="text-xl font-semibold">
            {t("signIn.joined", "You are in, {name}", { name: joined.name })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t(
              "signIn.noPasskeyYet",
              "Your passkey was not created. Try again, or add one later in Settings > You. Until then, only this browser opens your name.",
            )}
          </p>
          {error ? (
            <Alert variant="destructive">
              <Icon name="alert" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <Button type="button" disabled={busy} onClick={() => void enterWithPasskey()}>
            {t("signIn.create", "Create a Passkey")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onSignedIn(joined)}
          >
            {t("signIn.without", "Continue without a Passkey")}
          </Button>
        </div>
      </main>
    );
  if ((start || startHere) && !invite && !pasting && !declined)
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="grid w-full max-w-sm gap-4">
          <h1 className="text-xl font-semibold">{t("start.title", "Welcome")}</h1>
          <p className="text-sm text-muted-foreground">
            {refused
              ? t(
                  "start.refused",
                  "This browser's key no longer opens “{name}”. Sign in to come back to it, or start anew under another name.",
                  { name: refused },
                )
              : startHere
                ? t(
                    "start.aboutHere",
                    "You can start at once, without an account. What you make stays in this browser and works without a network. You can move it to this server later, to share it or to open it elsewhere.",
                  )
                : t(
                    "start.about",
                    "You can start at once, without an account. This browser keeps a key that opens what you make here, so use a browser that only you use.",
                  )}
          </p>
          {error ? (
            <Alert variant="destructive">
              <Icon name="alert" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          {inBrowser}
          {start ? (
            <Button
              type="button"
              variant={startHere ? "outline" : "default"}
              disabled={busy}
              onClick={() => void startNow()}
            >
              {refused
                ? t("start.anew", "Start Anew")
                : startHere
                  ? t("start.server", "Start on This Server")
                  : t("start.start", "Start")}
            </Button>
          ) : null}
          {passkey ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void usePasskey()}
            >
              {t("signIn.passkey", "Sign In with a Passkey")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setError(undefined);
              setPasting(true);
            }}
          >
            {t("start.invite", "I Have an Invite Link")}
          </Button>
        </div>
      </main>
    );
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <form
        className="grid w-full max-w-sm gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          if (invite) void (addPasskey ? enterWithPasskey() : enter(invite));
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
            ? addPasskey
              ? t(
                  "signIn.invitedPasskey",
                  "There is no password. This browser keeps a key that signs you in, so use a browser that only you use. A passkey lets you in on your other devices, and here again if this browser loses its key.",
                )
              : t(
                  "signIn.invited",
                  "There is no password. This browser keeps a key that signs you in, so use a browser that only you use.",
                )
            : refused
              ? passkey
                ? t(
                    "signIn.refusedPasskey",
                    "This browser's key no longer opens “{name}”. Sign in with your passkey, or link this browser from another of your devices, in Settings > You. Or ask the person who runs this application for a new invite link.",
                    { name: refused },
                  )
                : t(
                    "signIn.refused",
                    "This browser's key no longer opens “{name}”. Ask the person who runs this application for a new invite link. Or link this browser from another of your devices, in Settings > You.",
                    { name: refused },
                  )
              : passkey
                ? t("signIn.havePasskey", "If you have been here before, use your passkey.")
                : t(
                    "signIn.needInvite",
                    "You need an invite. Ask the person who runs this application for a link, and open it in this browser.",
                  )}
        </p>
        {invite && invite === invited && invitation?.by && !to ? (
          <p className="text-sm">{t("signIn.by", "{by} invites you.", { by: invitation.by })}</p>
        ) : null}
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
        {signInWithPasskey}
        {signInWithPasskey && !refused ? (
          <p className="text-sm text-muted-foreground">
            {t(
              "signIn.newHere",
              "New here? Open the invite link you were sent, or paste it below. The person who runs this application makes these links.",
            )}
          </p>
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
        <Button
          type="submit"
          variant={signInWithPasskey ? "outline" : "default"}
          disabled={busy || (!invite && !link.trim())}
        >
          {invite && addPasskey
            ? t("signIn.create", "Create a Passkey")
            : to
              ? t("signIn.join", "Join")
              : t("signIn.continue", "Continue")}
        </Button>
        {invite && addPasskey ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void enter(invite)}
          >
            {to
              ? t("signIn.joinWithout", "Join without a Passkey")
              : t("signIn.without", "Continue without a Passkey")}
          </Button>
        ) : null}
        {invite ? null : (
          <p className="text-xs text-muted-foreground">
            {t(
              "signIn.runIt",
              "Do you run this application yourself? Its “invite” command on the server makes a link, for you too.",
            )}
          </p>
        )}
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
