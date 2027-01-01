// The PeerShare fragment's public contract (statewalker/statewalker-platform#326): sandclaw's
// PeerShare on the platform. A member shares local HTTP services with Guests they invite, over an
// HTTPeers mesh whose hub is the member's own page. The runtime keeps each member's Sharer (a name
// and the Services); the mesh, the Guests and each Service's health live in the page that shares,
// because only the member's browser reaches what is on the member's machine. No command here is
// exposed to agents: sharing a machine's services is its owner's act. In the fragment declaration
// API (ADR fragment-declaration-api, statewalker/statewalker-root#1012): commands with their title,
// input, output and errors in core.sdk's schema API (plain JSON Schema as they are), every key
// built by `declare(ID)` from the id written once, an adapter as the only gateway to the server
// part, a typed change. It imports only core.sdk's declaration and schema API.

import type { ArgsOf, Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.peershare";
const { command, adapter, change, viewObject } = declare(ID);

/** How the Sharer's page reaches a Service: `bridged` (this machine or its network, through the
 * local proxy) or `direct` (an https site that allows the page with CORS). */
export const SERVICE_KINDS = ["bridged", "direct"] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

/** Why a draft is refused: a key of the fragment's texts (`refusal.<reason>`). */
export const REFUSAL_REASONS = [
  "needs-name",
  "name-taken",
  "unknown-kind",
  "unknown-service",
  "not-a-url",
  "not-http",
  "needs-https",
  "needs-domain-name",
  "local-needs-bridge",
  "remote-is-direct",
  "not-local",
] as const;
export type Refusal = (typeof REFUSAL_REASONS)[number];

const Kind = s.enum(SERVICE_KINDS, {
  description: "How it is reached: bridged (the local proxy) or direct (an https site)",
});
const ServiceId = s.string({ description: "The Service's id" });
const Draft = {
  name: s.string({ maxLength: 200, description: "The Service's name" }),
  kind: Kind,
  target: s.string({ maxLength: 2048, description: "Its address (a URL)" }),
  isDefault: s.optional(s.boolean({ description: "Whether it is the Default" })),
};
const ServiceSchema = s.object({
  id: ServiceId,
  name: s.string(),
  kind: s.enum(SERVICE_KINDS),
  target: s.string(),
  enabled: s.boolean(),
  isDefault: s.boolean(),
});
const SharerSchema = s.object({
  name: s.string({ description: "The name Guests see" }),
  services: s.array(ServiceSchema, { description: "The shared Services" }),
});
/** A refused draft: its reason, and why in the interface language. */
const Refused = s.object(
  { reason: s.enum(REFUSAL_REASONS), message: s.string() },
  { description: "{message}" },
);

/** A shared Service, as the runtime keeps it: its id (its name made an id, `dev-server`, unique
 * among the Sharer's Services), name, kind and target; `enabled` off pauses it;
 * `isDefault` is what a Guest opens first, exactly one while there is any Service. */
export type SharedService = Infer<typeof ServiceSchema>;

/** A member's Sharer: the name Guests see, and the Services. */
export type Sharer = Infer<typeof SharerSchema>;

/** The caller's Sharer. */
export const GetSharer = command("sharer", {
  title: "PeerShare",
  categories: ["Sharing"],
  tags: ["peershare.read"],
  access: "read",
  output: SharerSchema,
});
/** The name Guests see ("Dirk's services"). */
export const SetName = command("set-name", {
  title: "Set the Sharer's Name",
  categories: ["Sharing"],
  tags: ["peershare.manage"],
  input: { name: s.string({ maxLength: 200, description: "The name Guests see" }) },
  output: SharerSchema,
});
/** A new Service; the first one is the Default. Refused when its target cannot be shared that way. */
export const AddService = command("add-service", {
  title: "Add a Shared Service",
  categories: ["Sharing"],
  tags: ["peershare.share"],
  input: Draft,
  output: s.object({ id: ServiceId }),
  errors: { refused: Refused },
});
export const EditService = command("edit-service", {
  title: "Edit a Shared Service",
  categories: ["Sharing"],
  tags: ["peershare.share"],
  input: { id: ServiceId, ...Draft },
  output: ServiceSchema,
  errors: { refused: Refused },
});
export const RemoveService = command("remove-service", {
  title: "Remove a Shared Service",
  categories: ["Sharing"],
  tags: ["peershare.share"],
  input: {
    id: ServiceId,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: SharerSchema,
  errors: { refused: Refused },
});
/** Brings back a Service that was removed, as it was: paused when it was. */
export const RestoreService = command("restore-service", {
  title: "Bring a Shared Service Back",
  categories: ["Sharing"],
  tags: ["peershare.share"],
  input: {
    service: s.object(
      {
        id: s.string({ maxLength: 300 }),
        name: s.string({ maxLength: 200 }),
        kind: s.enum(SERVICE_KINDS),
        target: s.string({ maxLength: 2048 }),
        enabled: s.boolean(),
        isDefault: s.boolean(),
      },
      { description: "The Service, as it was" },
    ),
  },
  output: SharerSchema,
  errors: { refused: Refused },
});
/** Pauses a Service (Guests are told so) or resumes it. */
export const ToggleService = command("toggle-service", {
  title: "Pause or Resume a Shared Service",
  categories: ["Sharing"],
  tags: ["peershare.share"],
  input: { id: ServiceId, enabled: s.boolean({ description: "Shown to Guests" }) },
  output: ServiceSchema,
  errors: { refused: Refused },
});
export const SetDefault = command("set-default", {
  title: "Make a Service the Default",
  categories: ["Sharing"],
  tags: ["peershare.manage"],
  input: { id: ServiceId },
  output: SharerSchema,
  errors: { refused: Refused },
});
const Surface = s.object({ surfaceId: s.string({ description: "The view's surface" }) });
/** Opens the caller's Sharer view, where sharing runs while it is open. */
export const ShowSharer = command("show", {
  title: "PeerShare",
  categories: ["Sharing"],
  tags: ["peershare", "sharing"],
  access: "read",
  output: Surface,
});
/** Opens the caller's Guest view: an Invite this page holds is joined there. The Invite never
 * reaches the runtime: the page keeps it. */
export const ShowGuest = command("guest", {
  title: "PeerShare Invite",
  categories: ["Sharing"],
  tags: ["peershare", "sharing"],
  access: "read",
  output: Surface,
});

/** A Service as the form gives it: its name, kind and target; `isDefault` on makes it the
 * Default, off moves the Default to another one. */
export type ServiceDraft = ArgsOf<typeof AddService>;

/** A refused draft, as the server part answers it (data: an error crossing RPC keeps none of its
 * fields): its reason, which the commands tell in the interface language. */
export type RefusedDraft = Failed<"refused", { reason: Refusal }>;

/** Each member's Sharer, as the server part keeps it: for the fragment's commands and views, the
 * only part of the runtime half that knows the server part. It acts as its caller; a refused
 * draft answers `RefusedDraft`. The server part's methods are checked against it
 * (`ServerOf<SharersApi>`, src/server.ts). */
export interface SharersApi {
  sharer(user: string): Promise<Sharer>;
  setName(user: string, name: string): Promise<Sharer>;
  add(user: string, draft: ServiceDraft): Promise<{ id: string } | RefusedDraft>;
  edit(user: string, id: string, draft: ServiceDraft): Promise<SharedService | RefusedDraft>;
  remove(user: string, id: string): Promise<Sharer | RefusedDraft>;
  restore(user: string, service: SharedService): Promise<Sharer | RefusedDraft>;
  toggle(user: string, id: string, enabled: boolean): Promise<SharedService | RefusedDraft>;
  setDefault(user: string, id: string): Promise<Sharer | RefusedDraft>;
}
export const Sharers = adapter<SharersApi>("sharers");

/** A member's Sharer changed (`user`: whose). */
export const SharerChanged = change<{ user: string }>("sharer-changed");

/** A member's part of a view id: lower case letters, digits and hyphens. */
const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
/** The Sharer view: one per member (`params.user`). */
export const SHARER_TYPE = viewObject("sharer").type;
export const SHARER_VIEW_PREFIX = "peershare-sharer-";
export const sharerView = (user: string) => `${SHARER_VIEW_PREFIX}${part(user)}`;
/** The Guest view: one per member (`params.user`). */
export const GUEST_TYPE = viewObject("guest").type;
export const GUEST_VIEW_PREFIX = "peershare-guest-";
export const guestView = (user: string) => `${GUEST_VIEW_PREFIX}${part(user)}`;

/** The client half's components: each draws its view object's whole data model. */
export const PEERSHARE_SHARER = "PeerShareSharer";
export const PEERSHARE_GUEST = "PeerShareGuest";
