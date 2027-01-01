// What the explorer's menus offer on a recording.

import { Access, parentUri, provide } from "@statewalker/core.sdk";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, Transcribe } from "./api.js";
import { RECORDINGS } from "./listening.js";
import { Transcriber } from "./tokens.js";

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }): Promise<FileAction[]> {
        const [file] = uris;
        if (!file || uris.length > 1 || !RECORDINGS.test(file)) return [];
        const rights = workspace.require(Access).of(caller ? { caller } : {});
        if (!["write", "admin"].includes(rights(`${parentUri(file)}/a.md`))) return [];
        // nothing is offered where no model is shipped
        if (!(await workspace.requireFor(Transcriber, undefined).look({ hash: "none" }))) return [];
        const t = await workspace.require(L10n).translator(ID);
        return [
          {
            title: t("action", "Transcribe…"),
            icon: "captions",
            group: "new",
            command: Transcribe.id,
            args: { file, choose: true },
          },
        ];
      },
    }),
  });
