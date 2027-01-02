// What the explorer's menus offer on a document.

import { Access, parentUri, provide } from "@statewalker/core.sdk";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, MOST, Translate, UpdateTranslation } from "./api.js";
import { DOCUMENTS } from "./documents.js";
import { canTranslate } from "./steps.js";
import { Kept } from "./tokens.js";

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }): Promise<FileAction[]> {
        const [file] = uris;
        if (!file || uris.length > MOST || !uris.every((uri) => DOCUMENTS.test(uri))) return [];
        const rights = workspace.require(Access).of(caller ? { caller } : {});
        if (!["write", "admin"].includes(rights(`${parentUri(file)}/a.md`))) return [];
        // offered without a model too: the command then says what is missing, and where to set it
        if (!canTranslate(workspace)) return [];
        const known =
          uris.length === 1 &&
          (await workspace.requireFor(Kept, undefined).about(file)).some(({ uri }) =>
            ["write", "admin"].includes(rights(uri)),
          );
        const t = await workspace.require(L10n).translator(ID);
        return [
          {
            title: t("action", "Translate…"),
            icon: "languages",
            group: "new",
            command: Translate.id,
            args: { files: [...uris], choose: true },
          },
          ...(known
            ? [
                {
                  title: t("update", "Update Translation"),
                  icon: "refresh-cw",
                  group: "new" as const,
                  command: UpdateTranslation.id,
                  args: { files: [file] },
                },
              ]
            : []),
        ];
      },
    }),
  });
