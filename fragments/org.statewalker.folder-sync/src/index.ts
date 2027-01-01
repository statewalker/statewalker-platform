// The folder synchronization fragment: pairs of folders, on any storages, whose files are kept the
// same, both ways. engine.ts keeps two FilesApi the same over a third one, with webrun-builder's
// engine; pairs.ts runs it when files change and from time to time; the server part keeps the
// pairs, what each synchronization knows, and the clock. The explorer shows a pair on both its
// folders (info.ts), and the Synchronized Folders view lists them all.

import {
  Access,
  adapter,
  defineFragment,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.sdk";
import { ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { NOTICE_CHOICES, NOTICES_GROUP, Workbench } from "@statewalker/system.workbench/api";
import { ID, PairStore, type PairStoreApi } from "./api.js";
import { commands } from "./commands.js";
import { fileInfo } from "./info.js";
import { answer, EVERY, NOTIFY, pairsOf } from "./pairs.js";
import type { server } from "./server.js";
import { pairsType } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Folder Synchronization",
  requires: [Access, L10n, ProjectChanges, ProjectFiles, Views, Workbench],
  settings: { [EVERY.key]: EVERY.default, [NOTIFY]: "toast" },
  answer,
  contributes: [
    // the pairs, their state and their clock are the runtime's own: the commands check the caller
    adapter<PairStoreApi, typeof server>(PairStore, (f) => {
      const store = () => f.asRuntime().server;
      return {
        list: () => store().list(),
        add: (pair) => store().add(pair),
        remove: (id) => store().remove(id),
        looked: (id, looked) => store().looked(id, looked),
        wake: (wait) => store().wake(wait),
        rpc: (method, args) => store().rpc(method, args),
      };
    }),
    ...commands(),
    ...fileInfo(),
    pairsType,
    settingsGroup({ id: ID, title: "Synchronized Folders", icon: "folder-sync", order: 58 }),
    setting({
      key: EVERY.key,
      group: ID,
      title: "Check whole folders for changes made elsewhere every",
      type: "choice",
      choices: [
        { value: "5", label: "5 minutes" },
        { value: "15", label: "15 minutes" },
        { value: "60", label: "60 minutes" },
        { value: "1440", label: "24 hours" },
      ],
    }),
    setting({
      key: NOTIFY,
      group: NOTICES_GROUP,
      title: "Synchronized folders need a choice, or cannot be reached",
      type: "choice",
      choices: NOTICE_CHOICES,
    }),
  ],
  start: ({ workspace }) => pairsOf(workspace).follow(),
});
