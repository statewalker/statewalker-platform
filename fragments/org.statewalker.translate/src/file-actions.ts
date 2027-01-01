// What the explorer's menus offer on a document.

import { Access, parentUri, provide } from "@statewalker/core.sdk";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, Translate } from "./api.js";
import { DOCUMENTS } from "./documents.js";
import { translates } from "./steps.js";

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }): Promise<FileAction[]> {
        const [file] = uris;
        if (!file || uris.length > 1 || !DOCUMENTS.test(file)) return [];
        const rights = workspace.require(Access).of(caller ? { caller } : {});
        if (!["write", "admin"].includes(rights(`${parentUri(file)}/a.md`))) return [];
        // nothing is offered where no model is set up
        if (!(await translates(workspace))) return [];
        const t = await workspace.require(L10n).translator(ID);
        return [
          {
            title: t("action", "Translate…"),
            icon: "languages",
            group: "new",
            command: Translate.id,
            args: { file, choose: true },
          },
        ];
      },
    }),
  });
