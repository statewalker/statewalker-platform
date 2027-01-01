// The wiki's adapter (ADR fragment-declaration-api, point 2): the only gateway of its commands
// and views to its server part. It acts as the caller it was made for.

import { adapter } from "@statewalker/core.sdk";
import { SnapshotsChanged, WikiStore, type WikiStoreApi } from "./api.js";
import type { server } from "./server.js";

export const adapters = () => [
  adapter<WikiStoreApi, typeof server>(WikiStore, (f) => ({
    visible: (uris) => f.server.visible(uris),
    saveSnapshot: async (user, kind, title, answers) => {
      const saved = await f.server.saveSnapshot(user, kind, title, answers);
      await f.publish(SnapshotsChanged, { user });
      return saved;
    },
    snapshots: (user) => f.server.snapshots(user),
    snapshot: (user, id) => f.server.snapshot(user, id),
    deleteSnapshot: async (user, id) => {
      const deleted = await f.server.deleteSnapshot(user, id);
      if (deleted !== null) await f.publish(SnapshotsChanged, { user });
      return deleted;
    },
    restoreSnapshot: async (user, id) => {
      const restored = await f.server.restoreSnapshot(user, id);
      if (restored) await f.publish(SnapshotsChanged, { user });
      return restored;
    },
  })),
];
