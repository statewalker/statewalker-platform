// The mesh in a browser page (sandclaw's peershare.share `./browser`): the Sharer's node is
// httpeers-member's browser profile with a membership gater (a hub in a tab); a Guest's member
// needs no ServiceWorker edge, because PeerShare calls the mesh through the member's JavaScript
// `fetch`. Keys, the hub's members and the Guest's identity live in this browser's IndexedDB, never
// in the runtime: they are this browser's, like the Services it can reach.

import { privateKeyFromProtobuf, privateKeyToProtobuf } from "@libp2p/crypto/keys";
import { idbStorage } from "@statewalker/httpeers-hub/browser";
import { createBrowserNode } from "@statewalker/httpeers-member/browser";
import { createStore, del, get, set, type UseStore } from "idb-keyval";
import type {
  GuestIdentity,
  GuestStore,
  KeyStore,
  MeshInit,
  MeshPlatform,
  PeerKey,
} from "./types.js";

/** `dev` lets the browser dial a plain `ws://` relay on the loopback (a developer's machine). */
export function browserMeshPlatform(init: { dev?: boolean } = {}): MeshPlatform {
  const dev = init.dev ?? false;
  return {
    createSharerNode: ({ privateKey, isMember }) =>
      createBrowserNode({ dev, privateKey, isMember: (peerId) => isMember()(peerId) }),
    member: {
      createNode: ({ privateKey }) => {
        if (privateKey == null) throw new Error("PeerShare always gives a Guest its key.");
        return createBrowserNode({ dev, privateKey });
      },
    },
  };
}

/** One database per member of the page's runtime: two members on one browser stay apart. */
const store = (user: string): UseStore => createStore(`peershare:${user}`, "state");

function idbKeyStore(db: UseStore, name: string): KeyStore {
  return {
    load: async () => {
      const bytes = await get<Uint8Array>(`key:${name}`, db);
      return bytes == null ? undefined : (privateKeyFromProtobuf(bytes) as PeerKey);
    },
    save: (key) => set(`key:${name}`, privateKeyToProtobuf(key), db),
    clear: () => del(`key:${name}`, db),
  };
}

interface StoredGuest extends Omit<GuestIdentity, "privateKey"> {
  privateKey: Uint8Array;
}

function idbGuestStore(db: UseStore): GuestStore {
  return {
    load: async () => {
      const stored = await get<StoredGuest>("guest", db);
      if (stored == null) return undefined;
      return {
        ...stored,
        privateKey: privateKeyFromProtobuf(stored.privateKey) as PeerKey,
      };
    },
    save: (identity) =>
      set("guest", { ...identity, privateKey: privateKeyToProtobuf(identity.privateKey) }, db),
    clear: () => del("guest", db),
  };
}

/** Everything the Sharer's hub and a Guest need in a page, for the member `user`. */
export function browserMesh(init: {
  user: string;
  relayAddrs: string[];
  invitePage: string;
  dev?: boolean;
}): MeshInit {
  const db = store(init.user);
  return {
    platform: browserMeshPlatform({ dev: init.dev ?? false }),
    relayAddrs: init.relayAddrs,
    invitePage: init.invitePage,
    sharerKey: idbKeyStore(db, "sharer"),
    hubStorage: idbStorage(`peershare-hub:${init.user}`),
    guestStore: idbGuestStore(db),
  };
}
