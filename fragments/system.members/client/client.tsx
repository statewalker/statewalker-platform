// The members fragment's client half: the Team view's Invite button with its dialog, and the
// Invitations view (after sandclaw's ui-protos: team, invitations-log). An invite's link opens a
// name on the host, so it is made by this page, shown here once, and never put in a view's data:
// the runtime only keeps what became of it.

import { isUserName } from "@statewalker/core.sdk/access/sign-in";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import {
  CopyValue,
  makeInvite,
  mayInvite,
  PAGE,
  runOn,
  useModel,
} from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  Input,
  Label,
  NativeSelect,
  ScrollArea,
} from "@statewalker/core.ui.view-shadcn";
import { qrSvg } from "@statewalker/httpeers-qr";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useId, useMemo, useState } from "react";
import {
  INVITATIONS_PANEL,
  INVITE_BUTTON,
  type Invitation,
  invitationsView,
  ROLES,
  type Role,
} from "../src/api.js";

type Labels = Record<string, string>;
type Say = (key: string, params?: Record<string, string>) => string;

/** A label, its `{name}`s filled. */
const sayer =
  (labels: Labels): Say =>
  (key, params = {}) =>
    (labels[key] ?? key).replace(/\{(\w+)\}/g, (m, name) => params[name] ?? m);

const locale = () => document.documentElement.lang || undefined;
const when = (ms: number) =>
  new Date(ms).toLocaleString(locale(), {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
/** "7 days", in the interface language. */
const days = (n: number) =>
  new Intl.NumberFormat(locale(), { style: "unit", unit: "day", unitDisplay: "long" }).format(n);

type Made = Awaited<ReturnType<typeof makeInvite>>;

export interface InviteDialogProps {
  say: Say;
  make?: typeof makeInvite;
  onClose(): void;
}

/** Whom the invite is for and what they may do, then its link, once. */
export function InviteDialog({ say, make = makeInvite, onClose }: InviteDialogProps) {
  const id = useId();
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [ttl, setTtl] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [made, setMade] = useState<Made>();
  const asked = name.trim().toLowerCase();
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      setMade(await make({ name: asked, role, days: ttl }));
      setName("");
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    }
    setBusy(false);
  };
  const svg = useMemo(() => {
    try {
      return made && qrSvg(made.link);
    } catch {
      return undefined; // too long for a code: the link is there
    }
  }, [made]);
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {made ? say("invite.for", { name: made.name }) : say("invite.title")}
          </DialogTitle>
          <DialogDescription>
            {made ? say("invite.once", { name: made.name }) : say("invite.hint")}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {made ? (
          <>
            {svg ? (
              // drawn here from the link, never taken from outside, so it is safe to insert
              <div
                role="img"
                aria-label={say("invite.qr")}
                className="mx-auto size-64 rounded-md bg-white p-2 [&>svg]:size-full"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            ) : null}
            <CopyValue
              text={made.link}
              label={say("invite.link")}
              words={{ copy: say("invite.copy"), copied: say("invite.copied") }}
            />
            <p className="text-xs text-muted-foreground">
              {say("invite.until", { when: when(made.expires) })}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setMade(undefined)}>
                {say("invite.another")}
              </Button>
              <Button onClick={onClose}>{say("invite.done")}</Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && isUserName(asked)) void submit();
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-name`}>{say("invite.name")}</Label>
              <Input
                id={`${id}-name`}
                autoComplete="off"
                autoCapitalize="none"
                aria-describedby={`${id}-hint`}
                aria-invalid={!!asked && !isUserName(asked)}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                {say("invite.nameHint")}
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-role`}>{say("invite.role")}</Label>
              <NativeSelect
                id={`${id}-role`}
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
              >
                {[...ROLES].reverse().map((r) => (
                  <option key={r} value={r}>
                    {say(`role.${r}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-days`}>{say("invite.days")}</Label>
              <NativeSelect
                id={`${id}-days`}
                value={String(ttl)}
                onChange={(e) => setTtl(Number(e.target.value))}
              >
                {[1, 7, 30].map((n) => (
                  <option key={n} value={n}>
                    {days(n)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {say("invite.cancel")}
              </Button>
              <Button type="submit" disabled={busy || !isUserName(asked)}>
                {say("invite.make")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Whether this page's host lets an owner invite; false until it says so. */
function useMayInvite(): boolean {
  const [may, setMay] = useState(false);
  useEffect(() => {
    let on = true;
    mayInvite().then(
      (yes) => on && setMay(yes),
      () => {},
    );
    return () => {
      on = false;
    };
  }, []);
  return may;
}

/** The Team view's buttons, for an owner on a host that lets them invite. */
export function InviteSomeone({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as { invites?: Labels | null; waiting?: number };
  const [open, setOpen] = useState(false);
  const may = useMayInvite();
  if (!may || !m?.invites) return null;
  const say = sayer(m.invites);
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={() => setOpen(true)}>
        <Icon name="users" />
        {say("invite.open")}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => runOn(client, surfaceId, "invitations", { page: PAGE })}
      >
        {m.waiting ? say("invites.waiting", { count: String(m.waiting) }) : say("invites.open")}
      </Button>
      {open ? <InviteDialog say={say} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

const STATES = ["waiting", "accepted", "declined", "expired", "cancelled"] as const;
const VARIANT = {
  waiting: "default",
  accepted: "secondary",
  declined: "destructive",
  expired: "outline",
  cancelled: "outline",
} as const;
const DAY = 86_400_000;

/** Without case or accents: "ines" finds "Inès". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** What became of it, in a sentence. */
function outcome(i: Invitation, say: Say): string {
  if (i.state === "waiting") return say("outcome.waiting", { when: when(i.expires) });
  if (i.state === "cancelled" && i.ended === undefined) return say("outcome.void", { by: i.by });
  if (i.state === "cancelled" && !i.endedBy)
    return say("outcome.ended", { when: when(i.ended ?? 0) });
  return say(`outcome.${i.state}`, { when: when(i.ended ?? i.expires), by: i.endedBy ?? i.by });
}

interface InvitationsModel {
  labels?: Labels;
  invitations?: Invitation[];
  error?: string;
}

/** Each invite made here, with what became of it; found by a name, a state and a period. */
export function InvitationsPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as InvitationsModel;
  const say = sayer(m?.labels ?? {});
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState(30);
  const [only, setOnly] = useState<(typeof STATES)[number]>();
  if (!m?.labels) return null;
  const all = m.invitations ?? [];
  const since = period ? Date.now() - period * DAY : 0;
  const words = plain(query.trim());
  const found = all.filter(
    (i) =>
      Math.max(i.created, i.ended ?? 0) >= since &&
      (!words || plain(i.name).includes(words) || plain(i.by).includes(words)),
  );
  const shown = only ? found.filter((i) => i.state === only) : found;
  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <h2 className="font-semibold">{say("invites.title")}</h2>
      {m.error ? (
        <Alert variant="destructive">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      {all.length ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Input
              type="search"
              className="min-w-40 flex-1"
              aria-label={say("invites.search")}
              placeholder={say("invites.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <NativeSelect
              aria-label={say("invites.period")}
              value={String(period)}
              onChange={(e) => setPeriod(Number(e.target.value))}
            >
              {[7, 30, 90].map((n) => (
                <option key={n} value={n}>
                  {days(n)}
                </option>
              ))}
              <option value={0}>{say("invites.ever")}</option>
            </NativeSelect>
          </div>
          <div className="flex flex-wrap gap-1">
            {[undefined, ...STATES].map((state) => (
              <Button
                key={state ?? "all"}
                size="sm"
                variant={only === state ? "secondary" : "ghost"}
                aria-pressed={only === state}
                onClick={() => setOnly(state)}
              >
                {state ? say(`state.${state}`) : say("invites.all")}{" "}
                {state ? found.filter((i) => i.state === state).length : found.length}
              </Button>
            ))}
          </div>
        </>
      ) : null}
      {shown.length ? (
        <ScrollArea className="min-h-0 flex-1">
          <ul>
            {shown.map((i) => (
              <li key={i.id} className="flex flex-wrap items-start gap-2 border-b py-3">
                <div className="min-w-48 flex-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{i.name}</span>
                    <span className="text-xs text-muted-foreground">{say(`role.${i.role}`)}</span>
                    <Badge variant={VARIANT[i.state]}>{say(`state.${i.state}`)}</Badge>
                  </p>
                  <p>{outcome(i, say)}</p>
                  <p className="text-xs text-muted-foreground">
                    {say("invites.by", { by: i.by, when: when(i.created) })}
                  </p>
                </div>
                {i.state === "waiting" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => runOn(client, surfaceId, "cancel", { id: i.id })}
                  >
                    {say("invites.cancel")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </ScrollArea>
      ) : (
        <p className="text-sm text-muted-foreground">
          {say(all.length ? "invites.noMatch" : "invites.none")}
        </p>
      )}
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(INVITE_BUTTON, InviteSomeone);
  renderer.component?.(INVITATIONS_PANEL, InvitationsPanel);
  renderer.surface?.({
    match: (id) => id.startsWith(invitationsView("")),
    title: (_id, model) =>
      String((model as { title?: string } | undefined)?.title ?? "Invitations"),
    icon: "users",
  });
}
