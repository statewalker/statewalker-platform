// What the explorer's menus offer on documents.

import { Access, parentUri, provide } from "@statewalker/core.sdk";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ConvertDocuments, ID, JoinDocuments } from "./api.js";
import { MAX_DOCUMENTS } from "./limits.js";
import { DOCUMENTS } from "./making.js";

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }): Promise<FileAction[]> {
        const [file] = uris;
        if (!file || uris.length > MAX_DOCUMENTS || !uris.every((uri) => DOCUMENTS.test(uri)))
          return [];
        // the result goes beside the first
        const rights = workspace.require(Access).of(caller ? { caller } : {});
        if (!["write", "admin"].includes(rights(`${parentUri(file)}/a.pdf`))) return [];
        const t = await workspace.require(L10n).translator(ID);
        const args = { files: [...uris], choose: true };
        const offered = [
          [t("action.convert", "Save in Another Format…"), "file-output", ConvertDocuments.id],
          ...(uris.length > 1
            ? [[t("action.join", "Join into One Document…"), "combine", JoinDocuments.id]]
            : []),
        ] as [string, string, string][];
        return offered.map(([title, icon, command]) => ({
          title,
          icon,
          group: "new",
          command,
          args,
        }));
      },
    }),
  });
