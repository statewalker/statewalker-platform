// The wiki's adapter (ADR fragment-declaration-api, point 2): the only gateway of its commands,
// views and background re-index to its server part. It acts as the caller it was made for; the
// re-index jobs are the runtime's own work, so they act as the runtime, explicitly.

import { adapter } from "@statewalker/core.kernel";
import { SnapshotsChanged, WikiStore, type WikiStoreApi } from "./api.js";
import type { server } from "./server.js";

export const adapters = () => [
  adapter<WikiStoreApi, typeof server>(WikiStore, (f) => ({
    visible: (uris) => f.server.visible(uris),
    saveSnapshot: async (user, kind, title, answers) => {
      const saved = await f.server.saveSnapshot(user, kind, title, answers, Date.now());
      await f.publish(SnapshotsChanged, { user });
      return saved;
    },
    snapshots: (user) => f.server.snapshots(user),
    snapshot: (user, id) => f.server.snapshot(user, id),
    deleteSnapshot: async (user, id) => {
      const deleted = await f.server.deleteSnapshot(user, id);
      if (deleted) await f.publish(SnapshotsChanged, { user });
      return deleted;
    },
    startReindex: (title, params) => f.asRuntime().server.startReindex(title, params),
    indexed: (job, step, report) => f.asRuntime().server.indexed(job, step, report),
  })),
];
