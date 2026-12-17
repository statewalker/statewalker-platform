// The PeerShare fragment's public contract (statewalker/statewalker-platform#326): sandclaw's
// PeerShare on the platform. A member shares local HTTP services with Guests they invite, over an
// HTTPeers mesh whose hub is the member's own page. The runtime keeps each member's Sharer (a name
// and the Services); the mesh, the Guests and each Service's health live in the page that shares,
// because only the member's browser reaches what is on the member's machine. No command here is
// exposed to agents: sharing a machine's services is its owner's act.

import { commandToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.peershare";

/** How the Sharer's page reaches a Service: `bridged` (this machine or its network, through the
 * local proxy) or `direct` (an https site that allows the page with CORS). */
export type ServiceKind = "bridged" | "direct";
export const SERVICE_KINDS: readonly ServiceKind[] = ["bridged", "direct"];

/** A Service as the form gives it. */
export interface ServiceDraft {
  name: string;
  kind: ServiceKind;
  target: string;
  /** On: this Service becomes the Default. Off: the Default moves to another one. */
  isDefault?: boolean;
}

/** A shared Service, as the runtime keeps it. */
export interface SharedService {
  /** Its name made an id (`dev-server`), unique among the Sharer's Services. */
  id: string;
  name: string;
  kind: ServiceKind;
  target: string;
  /** Off: Guests do not see it. */
  enabled: boolean;
  /** What a Guest opens first. Exactly one while there is any Service. */
  isDefault: boolean;
}

/** A member's Sharer: the name Guests see, and the Services. */
export interface Sharer {
  name: string;
  services: SharedService[];
}

type Id = { id: string };

/** The caller's Sharer. */
export const GetSharer = commandToken<Record<string, never>, Sharer>(`${ID}/sharer`, {
  access: "read",
});
/** The name Guests see ("Dirk's services"). */
export const SetName = commandToken<{ name: string }, Sharer>(`${ID}/set-name`);
/** A new Service; the first one is the Default. Refused when its target cannot be shared that way. */
export const AddService = commandToken<ServiceDraft, Id>(`${ID}/add-service`);
export const EditService = commandToken<Id & ServiceDraft, SharedService>(`${ID}/edit-service`);
export const RemoveService = commandToken<Id, Sharer>(`${ID}/remove-service`);
/** Shown to Guests, or hidden from them. */
export const ToggleService = commandToken<Id & { enabled: boolean }, SharedService>(
  `${ID}/toggle-service`,
);
export const SetDefault = commandToken<Id, Sharer>(`${ID}/set-default`);
/** Opens the caller's Sharer view, where sharing runs while it is open. */
export const ShowSharer = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});
/** Opens the caller's Guest view: an Invite this page holds is joined there. The Invite never
 * reaches the runtime: the page keeps it. */
export const ShowGuest = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/guest`, {
  access: "read",
});

/** A member's part of a view id: lower case letters, digits and hyphens. */
const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
/** The Sharer view: one per member (`params.user`). */
export const SHARER_TYPE = `${ID}/sharer`;
export const SHARER_VIEW_PREFIX = "peershare-sharer-";
export const sharerView = (user: string) => `${SHARER_VIEW_PREFIX}${part(user)}`;
/** The Guest view: one per member (`params.user`). */
export const GUEST_TYPE = `${ID}/guest`;
export const GUEST_VIEW_PREFIX = "peershare-guest-";
export const guestView = (user: string) => `${GUEST_VIEW_PREFIX}${part(user)}`;

/** The client half's components: each draws its view object's whole data model. */
export const PEERSHARE_SHARER = "PeerShareSharer";
export const PEERSHARE_GUEST = "PeerShareGuest";

/** The fragment's settings: the relay every peer reaches the mesh through (multiaddrs, one per
 * line or comma separated), and the page Invites open (empty: this page). */
export type Settings = {
  relay: string;
  "invite-page": string;
};
