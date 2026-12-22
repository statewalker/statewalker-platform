// The Sharer's screens about its Guests, after statewalker-sandbox's peershare-ui-protos
// (invite-dialog.tsx, guests.tsx): the Invite dialog and the Guests list. They take data and
// callbacks only, so each state is drawn without a mesh; client.tsx connects them.

import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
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
} from "@statewalker/core.ui.view-shadcn";
import { qrSvg } from "@statewalker/httpeers-qr";
import { useEffect, useId, useMemo, useState } from "react";
import { type Labels, say } from "./guest-screens.js";
import type { GuestRecord, SharerInvite } from "./mesh/types.js";

/** "3 h", "12 min": what is left of an Invite. */
function timeLeft(labels: Labels, ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min >= 60
    ? say(labels, "guests.invite.hours", { n: String(Math.round(min / 60)) })
    : say(labels, "guests.invite.minutes", { n: String(min) });
}

/** The time, again every `everyMs`: an open dialog must not go on offering an expired link. */
function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** The link as a QR code a phone's camera opens; nothing when the link is too long for one. */
function InviteQr({ url, label }: { url: string; label: string }) {
  const svg = useMemo(() => {
    try {
      return qrSvg(url);
    } catch {
      return undefined;
    }
  }, [url]);
  // drawn here from the link, never taken from outside, so it is safe to insert
  return svg ? (
    <div
      role="img"
      aria-label={label}
      className="mx-auto size-72 rounded-md bg-white p-2 [&>svg]:size-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  ) : null;
}

export interface InviteDialogProps {
  labels: Labels;
  /** The Invite just made; none while the Sharer says whom it is for. */
  invite?: SharerInvite;
  error?: string;
  onMake(guestName: string): void;
  /** Back to whom the next one is for. The links already made stay good. */
  onAnother(): void;
  onClose(): void;
}

/** Whom the Invite is for, then its link: once, for one person, within a day. */
export function InviteDialog({
  labels,
  invite,
  error,
  onMake,
  onAnother,
  onClose,
}: InviteDialogProps) {
  const [name, setName] = useState("");
  const [copied, setCopied] = useState("");
  const now = useNow(15_000);
  const id = useId();
  const who = invite?.guestName || say(labels, "guests.someone");
  const ended = invite?.used
    ? "guests.invite.used"
    : invite && invite.expiresAt <= now
      ? "guests.invite.expired"
      : undefined;
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {invite?.guestName
              ? say(labels, "guests.invite.for", { name: invite.guestName })
              : say(labels, "guests.invite")}
          </DialogTitle>
          <DialogDescription>{say(labels, "guests.invite.once")}</DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {!invite ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              onMake(name.trim());
              setName("");
            }}
          >
            <Label htmlFor={id}>{say(labels, "guests.name")}</Label>
            <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />
            <p className="text-xs text-muted-foreground">{say(labels, "guests.name.hint")}</p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {say(labels, "services.cancel")}
              </Button>
              <Button type="submit">{say(labels, "guests.invite.make")}</Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            {ended ? (
              <Alert data-testid="invite-ended">
                <AlertDescription>{say(labels, ended, { name: who })}</AlertDescription>
              </Alert>
            ) : (
              <div className="flex flex-col gap-3">
                <InviteQr url={invite.url} label={say(labels, "guests.invite.qr")} />
                <Label htmlFor={id}>{say(labels, "guests.invite.link")}</Label>
                <div className="flex gap-2">
                  <Input id={id} readOnly value={invite.url} data-testid="invite-link" />
                  <Button
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(invite.url);
                      setCopied(invite.url);
                    }}
                  >
                    <Icon name="copy" plain />
                    {say(labels, copied === invite.url ? "guests.copied" : "guests.copy")}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {say(labels, "guests.invite.expires", {
                    left: timeLeft(labels, invite.expiresAt - now),
                  })}
                </p>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={onAnother}>
                {say(labels, "guests.invite.another")}
              </Button>
              <Button onClick={onClose}>{say(labels, "guests.invite.done")}</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** "Dec 22, 2:03 PM", in the interface's language. */
const when = (ms: number) =>
  new Date(ms).toLocaleString(document.documentElement.lang || undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export interface GuestListProps {
  labels: Labels;
  guests: readonly GuestRecord[];
  /** Sharing is on: only then can a Guest be revoked. */
  canRevoke: boolean;
  onRevoke(peerId: string): void;
}

/** Who joined, by the name the Sharer gave them, and Revoke, which asks first. */
export function GuestList({ labels, guests, canRevoke, onRevoke }: GuestListProps) {
  const [revoking, setRevoking] = useState<{ peerId: string; name: string } | undefined>();
  if (guests.length === 0)
    return <p className="text-sm text-muted-foreground">{say(labels, "guests.empty")}</p>;
  return (
    <>
      <ul className="flex flex-col" data-testid="guests">
        {guests.map((g) => {
          const name = g.name || say(labels, "guests.guest", { id: g.peerId.slice(-6) });
          return (
            <li key={g.peerId} className="flex items-center justify-between gap-2 py-1">
              <span className="flex flex-wrap items-center gap-2 text-sm">
                {name}
                <Badge variant={g.status === "online" ? "secondary" : "outline"}>
                  {say(labels, `guests.${g.status}`)}
                </Badge>
                {g.joinedAt != null ? (
                  <span className="text-xs text-muted-foreground">
                    {say(labels, "guests.joined", { when: when(g.joinedAt) })}
                  </span>
                ) : null}
              </span>
              {canRevoke && (g.status === "online" || g.status === "away") ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setRevoking({ peerId: g.peerId, name })}
                >
                  {say(labels, "guests.revoke")}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <AlertDialog
        open={revoking != null}
        onOpenChange={(open) => (open ? null : setRevoking(undefined))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {say(labels, "guests.revoke.confirm", { name: revoking?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {say(labels, "guests.revoke.hint")} {say(labels, "guests.revoke.back")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{say(labels, "services.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (revoking) onRevoke(revoking.peerId);
              }}
            >
              {say(labels, "guests.revoke")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
