// "People", a group of the settings dialog: who has a name on this server, for its keepers, who
// invite others, give a new link to somebody who lost their key, and block. The workbench's `people`
// view, which has no data: each request is signed by this browser's key, and no runtime sees it.

import {
  Alert,
  AlertDescription,
  Button,
  Icon,
  Input,
  Label,
} from "@statewalker/core.ui.view-shadcn";
import { useEffect, useId, useState } from "react";
import { type HostPeople, hostInviteLink, needsNoLogin, person } from "../connection/index.js";
import { CopyValue } from "./copy-value.js";
import { useT } from "./workbench.js";

export interface PeopleSettingsProps {
  /** Whether nobody signs in on this page's host. */
  open?: () => Promise<boolean>;
  who?: Pick<typeof person, "name" | "people">;
  linkOf?: typeof hostInviteLink;
}

type Ask = Parameters<(typeof person)["people"]>[0];
type Person = HostPeople["people"][number];

const when = (ms: number) =>
  new Date(ms).toLocaleString(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

export function PeopleSettings({
  open = needsNoLogin,
  who = person,
  linkOf = hostInviteLink,
}: PeopleSettingsProps) {
  const t = useT();
  const field = useId();
  /** Why there is no list: nobody signs in here, or this person is no keeper. */
  const [none, setNone] = useState<"open" | "other">();
  const [me, setMe] = useState<string>();
  const [host, setHost] = useState<HostPeople>();
  const [name, setName] = useState("");
  const [keeper, setKeeper] = useState(false);
  const [made, setMade] = useState<{ name: string; link: string; again: boolean }>();
  /** What the keeper is asked to confirm, and about whom. */
  const [asking, setAsking] = useState<{ ask: Ask; name: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

  useEffect(() => {
    let shown = true;
    const read = async () => {
      const mine = (await open()) ? undefined : await who.name();
      if (!shown) return;
      if (!mine) return setNone("open");
      setMe(mine);
      const found = await who.people("people");
      if (shown) setHost(found);
    };
    read().catch((e) => {
      if (!shown) return;
      // 404: a host of an earlier version
      if ([403, 404].includes((e as { status?: number }).status ?? 0)) setNone("other");
      else setError(messageOf(e));
    });
    return () => {
      shown = false;
    };
  }, [open, who]);

  /** Asks the host, and shows who is there then; true when it was done. */
  const act = async (ask: Ask, about: string): Promise<boolean> => {
    setBusy(true);
    setError("");
    setMade(undefined);
    try {
      const now = await who.people(ask, about);
      setHost(now);
      if (now.invite)
        setMade({ name: about, link: linkOf(about, now.invite), again: ask === "renew-person" });
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    } finally {
      setBusy(false);
      setAsking(undefined);
    }
  };
  const invite = async () => {
    const about = name.trim().toLowerCase();
    if (about && (await act(keeper ? "invite-keeper" : "invite-person", about))) {
      setName("");
      setKeeper(false);
    }
  };
  const failure = error ? (
    <p role="alert" className="text-destructive">
      {error}
    </p>
  ) : null;

  if (none)
    return (
      <p className="text-sm text-muted-foreground">
        {none === "open"
          ? t("people.nobody", "Nobody signs in here, so there are no people to show.")
          : t(
              "people.notKeeper",
              "Only the keepers of this server see its people and invite others. Ask the person who runs it.",
            )}
      </p>
    );
  if (!host) return failure;

  const about = (p: Person) =>
    p.blocked
      ? t("people.blocked", "Blocked: {when}", { when: when(p.blocked) })
      : p.seen
        ? t("people.seen", "Last sign-in: {when}", { when: when(p.seen) })
        : t("people.added", "Added: {when}", { when: when(p.added) });
  const button = (ask: Ask, p: Person, text: string, label: string, confirm = true) => (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      aria-label={label}
      onClick={() => (confirm ? setAsking({ ask, name: p.name }) : void act(ask, p.name))}
    >
      {text}
    </Button>
  );
  /** Whether somebody else keeps the server too. */
  const others = (p: Person) =>
    host.people.some((o) => o.keeper && !o.blocked && o.name !== p.name);
  /** The question before `ask`, and its button. */
  const question = (ask: Ask, who: string): [string, string] => {
    const named = { name: who };
    if (ask === "block")
      return [
        t(
          "people.block.warning",
          "{name} can no longer sign in, and the invites they made end. What they have open now may stay so for up to an hour. Their files stay.",
          named,
        ),
        t("people.block.confirm", "Block {name}", named),
      ];
    if (ask === "renew-person")
      return [
        t(
          "people.renew.warning",
          "For when {name} lost their key and has no passkey. Whoever opens the link becomes {name} here, and the browsers and passkeys of {name} open nothing any more. Give it to them alone.",
          named,
        ),
        t("people.renew.confirm", "Make the Link"),
      ];
    if (ask === "trust")
      return [
        t(
          "people.trust.warning",
          "Scripts, tests and builds of {name} will run on this server, where code may be able to read the server's files and keys. {name} can open addresses to visitors too.",
          named,
        ),
        t("people.trust.confirm", "Trust {name}", named),
      ];
    return ask === "make-keeper"
      ? [
          t(
            "people.keeper.warning",
            "{name} will see everybody here, and can invite, block and make new links, for you too.",
            named,
          ),
          t("people.keeper.confirm", "Make {name} a Keeper", named),
        ]
      : [
          t("people.unkeep.warning", "{name} will no longer see or invite people here.", named),
          t("people.unkeep.confirm", "Remove the Role"),
        ];
  };

  return (
    <div className="grid justify-items-start gap-3 text-sm">
      <form
        className="grid w-full gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void invite();
        }}
      >
        <Label htmlFor={field}>{t("people.invite", "Invite somebody")}</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id={field}
            className="min-w-40 flex-1"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t("people.invite.name", "Their name here, such as ann")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={busy || !name.trim()}>
            {t("people.invite.make", "Make an Invite Link")}
          </Button>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={keeper} onChange={(e) => setKeeper(e.target.checked)} />
          {t("people.invite.keeper", "As a keeper, who can invite and block others too")}
        </label>
      </form>
      {made ? (
        <div role="status" className="grid w-full gap-2">
          <p>
            {made.again
              ? t(
                  "people.made.again",
                  "Send this link to {name}. It works once, for seven days, and is shown only now.",
                  { name: made.name },
                )
              : t(
                  "people.made",
                  "Send this link to {name}. Whoever opens it first takes that name. It works once, for seven days, and is shown only now.",
                  { name: made.name },
                )}
          </p>
          <CopyValue
            text={made.link}
            label={t("people.link", "the invite link")}
            words={{ copy: t("device.copy", "Copy"), copied: t("device.copied", "Copied") }}
          />
        </div>
      ) : null}
      {failure}
      {host.invites.length ? (
        <>
          <h3 className="mt-2 font-medium">{t("people.invites", "Waiting invites")}</h3>
          <ul className="grid w-full gap-2">
            {host.invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1">
                  <span className="block">{i.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t("people.invites.by", "By {by}, until {when}", {
                      by: i.by,
                      when: when(i.expires),
                    })}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={t("people.invites.endNamed", "End the invite of {name}", {
                    name: i.name,
                  })}
                  onClick={() => void act("end-invite", i.id)}
                >
                  {t("people.invites.end", "End")}
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <h3 className="mt-2 font-medium">{t("people.title", "People")}</h3>
      <ul className="grid w-full gap-2">
        {host.people.map((p) => (
          <li key={p.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 flex-1">
              <span className="block">
                {p.name}
                <span className="text-muted-foreground">
                  {p.name === me ? ` ${t("people.you", "(you)")}` : ""}
                  {p.keeper ? ` ${t("people.keeper", "keeper")}` : ""}
                  {p.visitor ? ` ${t("people.visitor", "came without an invite")}` : ""}
                </span>
              </span>
              <span className="block text-xs text-muted-foreground">{about(p)}</span>
            </span>
            {p.blocked ? (
              button(
                "unblock",
                p,
                t("people.unblock", "Let In Again"),
                t("people.unblockNamed", "Let {name} in again", { name: p.name }),
                false,
              )
            ) : (
              <span className="flex flex-wrap gap-2">
                {p.visitor
                  ? button(
                      "trust",
                      p,
                      t("people.trust", "Trust…"),
                      t("people.trustNamed", "Trust {name}…", { name: p.name }),
                    )
                  : null}
                {p.keeper && !others(p)
                  ? null // the last keeper stays
                  : p.keeper
                    ? button(
                        "unmake-keeper",
                        p,
                        t("people.unkeep", "No Longer a Keeper…"),
                        t("people.unkeepNamed", "{name}: no longer a keeper", { name: p.name }),
                      )
                    : button(
                        "make-keeper",
                        p,
                        t("people.make", "Make Keeper…"),
                        t("people.makeNamed", "Make {name} a keeper", { name: p.name }),
                      )}
                {p.name === me ? null : (
                  <>
                    {button(
                      "renew-person",
                      p,
                      t("people.renew", "New Link…"),
                      t("people.renewNamed", "New link for {name}", { name: p.name }),
                    )}
                    {button(
                      "block",
                      p,
                      t("people.block", "Block…"),
                      t("people.blockNamed", "Block {name}…", { name: p.name }),
                    )}
                  </>
                )}
              </span>
            )}
            {asking?.name === p.name ? (
              <Alert
                variant={asking.ask === "make-keeper" ? "default" : "destructive"}
                className="basis-full"
              >
                <Icon name="alert" />
                <AlertDescription>
                  {question(asking.ask, p.name)[0]}
                  <span className="mt-2 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={asking.ask === "make-keeper" ? "default" : "destructive"}
                      disabled={busy}
                      onClick={() => void act(asking.ask, p.name)}
                    >
                      {question(asking.ask, p.name)[1]}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setAsking(undefined)}>
                      {t("people.cancel", "Cancel")}
                    </Button>
                  </span>
                </AlertDescription>
              </Alert>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
