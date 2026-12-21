// The PeerShare fragment's public contract (statewalker/statewalker-platform#326): sandclaw's
// PeerShare on the platform. A member shares local HTTP services with Guests they invite, over an
// HTTPeers mesh whose hub is the member's own page. The runtime keeps each member's Sharer (a name
// and the Services); the mesh, the Guests and each Service's health live in the page that shares,
// because only the member's browser reaches what is on the member's machine. No command here is
// exposed to agents: sharing a machine's services is its owner's act. In the fragment declaration
// API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): commands with their title,
// input, output and errors in Valibot, an adapter as the only gateway to the server part, a typed
// change.

import { adapterToken, changeToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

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

/** Why a draft is refused: a key of the fragment's texts (`refusal.<reason>`). */
export type Refusal =
  | "needs-name"
  | "unknown-kind"
  | "unknown-service"
  | "not-a-url"
  | "not-http"
  | "needs-https"
  | "needs-domain-name"
  | "local-needs-bridge"
  | "remote-is-direct"
  | "not-local";
export const REFUSAL_REASONS: readonly Refusal[] = [
  "needs-name",
  "unknown-kind",
  "unknown-service",
  "not-a-url",
  "not-http",
  "needs-https",
  "needs-domain-name",
  "local-needs-bridge",
  "remote-is-direct",
  "not-local",
];

/** Each member's Sharer, as the server part keeps it: for the fragment's commands and views, the
 * only part of the runtime half that knows the server part. It acts as its caller; a refused
 * draft rejects with its reason as the message. */
export interface SharersApi {
  sharer(user: string): Promise<Sharer>;
  setName(user: string, name: string): Promise<Sharer>;
  add(user: string, draft: ServiceDraft): Promise<{ id: string }>;
  edit(user: string, id: string, draft: ServiceDraft): Promise<SharedService>;
  remove(user: string, id: string): Promise<Sharer>;
  toggle(user: string, id: string, enabled: boolean): Promise<SharedService>;
  setDefault(user: string, id: string): Promise<Sharer>;
}
export const Sharers = adapterToken<SharersApi>(`${ID}/sharers`);

/** A member's Sharer changed (`user`: whose). */
export const SharerChanged = changeToken<{ user: string }>(`${ID}/sharer-changed`);

const Kind = v.pipe(
  v.picklist(["bridged", "direct"]),
  v.description("How it is reached: bridged (the local proxy) or direct (an https site)"),
);
const ServiceId = v.pipe(v.string(), v.description("The Service's id"));
const Draft = {
  name: v.pipe(v.string(), v.maxLength(200), v.description("The Service's name")),
  kind: Kind,
  target: v.pipe(v.string(), v.maxLength(2048), v.description("Its address (a URL)")),
  isDefault: v.optional(v.pipe(v.boolean(), v.description("Whether it is the Default"))),
};
const ServiceSchema = v.object({
  id: ServiceId,
  name: v.string(),
  kind: v.picklist(["bridged", "direct"]),
  target: v.string(),
  enabled: v.boolean(),
  isDefault: v.boolean(),
});
const SharerSchema = v.object({
  name: v.pipe(v.string(), v.description("The name Guests see")),
  services: v.pipe(v.array(ServiceSchema), v.description("The shared Services")),
});
/** A refused draft: its reason, and why in the interface language. */
const Refused = json(
  v.pipe(
    v.object({ reason: v.picklist(REFUSAL_REASONS), message: v.string() }),
    v.description("{message}"),
  ),
);

/** The caller's Sharer. */
export const GetSharer = commandToken(`${ID}/sharer`, {
  title: "PeerShare",
  access: "read",
  output: json(SharerSchema),
});
/** The name Guests see ("Dirk's services"). */
export const SetName = commandToken(`${ID}/set-name`, {
  title: "Set the Sharer's Name",
  input: json(
    v.strictObject({
      name: v.pipe(v.string(), v.maxLength(200), v.description("The name Guests see")),
    }),
  ),
  output: json(SharerSchema),
});
/** A new Service; the first one is the Default. Refused when its target cannot be shared that way. */
export const AddService = commandToken(`${ID}/add-service`, {
  title: "Add a Shared Service",
  input: json(v.strictObject(Draft)),
  output: json(v.object({ id: ServiceId })),
  errors: { refused: Refused },
});
export const EditService = commandToken(`${ID}/edit-service`, {
  title: "Edit a Shared Service",
  input: json(v.strictObject({ id: ServiceId, ...Draft })),
  output: json(ServiceSchema),
  errors: { refused: Refused },
});
export const RemoveService = commandToken(`${ID}/remove-service`, {
  title: "Remove a Shared Service",
  input: json(v.strictObject({ id: ServiceId })),
  output: json(SharerSchema),
  errors: { refused: Refused },
});
/** Shown to Guests, or hidden from them. */
export const ToggleService = commandToken(`${ID}/toggle-service`, {
  title: "Show or Hide a Shared Service",
  input: json(
    v.strictObject({
      id: ServiceId,
      enabled: v.pipe(v.boolean(), v.description("Shown to Guests")),
    }),
  ),
  output: json(ServiceSchema),
  errors: { refused: Refused },
});
export const SetDefault = commandToken(`${ID}/set-default`, {
  title: "Make a Service the Default",
  input: json(v.strictObject({ id: ServiceId })),
  output: json(SharerSchema),
  errors: { refused: Refused },
});
const Surface = json(
  v.object({ surfaceId: v.pipe(v.string(), v.description("The view's surface")) }),
);
/** Opens the caller's Sharer view, where sharing runs while it is open. */
export const ShowSharer = commandToken(`${ID}/show`, {
  title: "PeerShare",
  access: "read",
  output: Surface,
});
/** Opens the caller's Guest view: an Invite this page holds is joined there. The Invite never
 * reaches the runtime: the page keeps it. */
export const ShowGuest = commandToken(`${ID}/guest`, {
  title: "PeerShare Invite",
  access: "read",
  output: Surface,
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
