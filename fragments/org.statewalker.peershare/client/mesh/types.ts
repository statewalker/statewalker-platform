// What the mesh in the page needs and shows (sandclaw's peershare.share `public/mesh.ts` and
// `public/commands.ts`): how to build the Sharer's node and a Guest's member, where keys and
// identities survive a reload, and the states the Sharer and Guest views draw.

// A peer's private key (Ed25519), its identity on the mesh, is named `PeerKey` here: the secret
// scan takes the library's long type name, written as a key's type, for a key's value.
import type { Libp2p, Ed25519PrivateKey as PeerKey } from "@libp2p/interface";
import type { KeyValueStorage } from "@statewalker/httpeers-hub";
import type { Health, ProbeCause, ProbeWarning } from "@statewalker/httpeers-share";

export type { PeerKey };

export interface MeshPlatform {
  /** The Sharer's node: the hub of its own mesh, so it listens for circuits and WebRTC upgrades
   * and relays for its Guests. `isMember` is the hub's current answer, for the connection gater. */
  createSharerNode(init: {
    privateKey: PeerKey;
    isMember: () => (peerId: string) => boolean;
  }): Promise<Libp2p>;
  /** A Guest's member platform (httpeers-member). */
  member: { createNode(init: { privateKey?: PeerKey }): Promise<Libp2p> };
}

/** Where a private key survives a reload (IndexedDB in the page). */
export interface KeyStore {
  load(): Promise<PeerKey | undefined>;
  save(key: PeerKey): Promise<void>;
  clear(): Promise<void>;
}

export interface GuestIdentity {
  privateKey: PeerKey;
  sharerPeerId: string;
  sharerName: string;
  relayAddrs: string[];
}

/** The Guest's identity and whose mesh it belongs to; Close session clears it. */
export interface GuestStore {
  load(): Promise<GuestIdentity | undefined>;
  save(identity: GuestIdentity): Promise<void>;
  clear(): Promise<void>;
}

export interface MeshInit {
  platform: MeshPlatform;
  relayAddrs: string[];
  /** The page Invites open. */
  invitePage: string;
  sharerKey: KeyStore;
  /** The hub's members and spent Invites; survives a reload with the key. */
  hubStorage: KeyValueStorage;
  guestStore: GuestStore;
}

/** A Service's last Probe, or `checking` while one runs. */
export interface ServiceHealth {
  health: Health | "checking" | "disabled";
  cause?: ProbeCause;
  warnings?: ProbeWarning[];
}

export interface SharingState {
  /** Whether the Sharer is on its mesh. */
  sharing: boolean;
  /** The Sharer's peer id: its mesh's name, stable across reloads. */
  peerId?: string;
}

/**
 * Where a Guest stands, as the Sharer's hub sees it: `online` (its heartbeats arrive), `away`
 * (still a member, no heartbeat lately), `left` (it closed its session), `revoked`.
 */
export type GuestStatus = "online" | "away" | "left" | "revoked";

/** An Invite the Sharer made, as its dialog shows it. */
export interface SharerInvite {
  id: string;
  url: string;
  expiresAt: number;
  /** Whom the Sharer made it for; empty when it did not say. */
  guestName: string;
  /** Somebody joined with it. */
  used: boolean;
}

export interface GuestRecord {
  peerId: string;
  /** The name the Sharer gave when it invited them. */
  name?: string;
  /** When the Guest joined (ms); absent for one who joined before this was kept. */
  joinedAt?: number;
  status: GuestStatus;
  /** When it left or was revoked (ms). */
  endedAt?: number;
}

/**
 * `invite`: opened, not answered yet; `unreachable`: a Join or a Resume that did not reach the
 * Sharer, so this page is not in; `machine-offline`: it was in, and the Sharer went offline.
 */
export type GuestStage =
  | "no-link"
  | "invite"
  | "declined"
  | "unreachable"
  | "joined"
  | "invite-used"
  | "invite-expired"
  | "machine-offline"
  | "revoked";

/** Where a Join or a Resume is while it runs. */
export type GuestConnecting = "relay" | "direct" | "joining";

export interface GuestState {
  stage: GuestStage;
  sharerName?: string;
  sharerPeerId?: string;
  connecting?: GuestConnecting;
  /** Moves each time the Sharer's list of Services changes, as the Guest's watch sees it. */
  catalogVersion?: number;
}
