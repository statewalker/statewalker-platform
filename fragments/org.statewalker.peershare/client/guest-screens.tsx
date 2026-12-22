// The Guest's screens before the shared Services, after statewalker-sandbox's peershare-ui-protos
// (guest-join.tsx): the Invite with Join and Decline, and the page that ends one. They take data
// and callbacks only, so each state is drawn without a mesh; client.tsx connects them.

import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import type { GuestConnecting, GuestStage } from "./mesh/types.js";

export type Labels = Record<string, string>;

/** A label, its `{name}` parameters filled in. */
export const say = (labels: Labels, key: string, params: Record<string, string> = {}) =>
  (labels[key] ?? key).replace(/\{(\w+)\}/g, (_, p: string) => params[p] ?? "");

/** The words of a Copy button. */
export const copyWords = (labels: Labels) => ({
  copy: say(labels, "guests.copy"),
  copied: say(labels, "guests.copied"),
});

export interface GuestInviteProps {
  labels: Labels;
  sharerName: string;
  /** This browser joined before: it comes back in, so there is nothing to decline. */
  returning: boolean;
  /** A Join or a Resume is under way. */
  joining: boolean;
  /** What it is doing now. */
  connecting?: GuestConnecting;
  /** The last try did not reach the Sharer. */
  unreachable: boolean;
  onJoin(): void;
  onDecline(): void;
  /** Gives up a session it had: the browser forgets it. */
  onClose(): void;
}

/** Who invites, and the choice: nothing joins before the Guest says so. */
export function GuestInvite({
  labels,
  sharerName: name,
  returning,
  joining,
  connecting,
  unreachable,
  onJoin,
  onDecline,
  onClose,
}: GuestInviteProps) {
  return (
    <Card className="mx-auto w-full max-w-md" data-testid="guest-invite">
      <CardHeader>
        <CardTitle className="text-base">
          {say(labels, returning ? "guest.returning" : "guest.invited", { name })}
        </CardTitle>
        <CardDescription>{say(labels, "guest.nothing-to-install")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {unreachable && !joining ? (
          <Alert data-testid="guest-unreachable">
            <AlertDescription>{say(labels, "guest.unreachable", { name })}</AlertDescription>
          </Alert>
        ) : null}
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon name="lock" plain />
          {say(labels, "guest.encrypted")}
        </p>
        <p className="text-xs text-muted-foreground">{say(labels, "guest.reopen")}</p>
      </CardContent>
      <CardFooter className="flex flex-col gap-2">
        <Button className="w-full" disabled={joining} onClick={onJoin}>
          {joining
            ? say(labels, "guest.joining")
            : unreachable
              ? say(labels, "guest.try-again")
              : say(labels, "guest.join-name", { name })}
        </Button>
        <Button
          className="w-full"
          variant="ghost"
          disabled={joining}
          onClick={returning ? onClose : onDecline}
        >
          {say(labels, returning ? "guest.close" : "guest.decline")}
        </Button>
        {/* mounted empty, so a screen reader hears each step as it appears */}
        <p role="status" className="text-center text-xs text-muted-foreground">
          {joining && connecting ? say(labels, `guest.connecting.${connecting}`) : ""}
        </p>
      </CardFooter>
    </Card>
  );
}

/** The stages an Invite or a session ends in. */
const ENDS = ["invite-used", "invite-expired", "declined", "revoked"] as const;
export type GuestEndStage = (typeof ENDS)[number];
export const isGuestEnd = (stage: GuestStage): stage is GuestEndStage =>
  (ENDS as readonly string[]).includes(stage);

/** Why it ended, and what the Guest can do about it. */
export function GuestEnd({
  labels,
  sharerName: name,
  stage,
}: {
  labels: Labels;
  sharerName: string;
  stage: GuestEndStage;
}) {
  return (
    <Card className="mx-auto w-full max-w-md" role="status">
      <CardHeader>
        <CardTitle className="text-base" data-testid="guest-stage">
          {say(labels, `guest.${stage}`, { name })}
        </CardTitle>
        <CardDescription>{say(labels, `guest.${stage}.hint`, { name })}</CardDescription>
      </CardHeader>
    </Card>
  );
}
