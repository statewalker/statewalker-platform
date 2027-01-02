// What the explorer's menus offer on pictures.

import { Access, parentUri, provide } from "@statewalker/core.sdk";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { CleanPictures, ConvertPictures, EditPicture, ID, WatermarkPictures } from "./api.js";
import { MAX_PICTURES } from "./limits.js";
import { PICTURES } from "./making.js";

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }) {
        const [file] = uris;
        if (!file || uris.length > MAX_PICTURES || !uris.every((uri) => PICTURES.test(uri)))
          return [];
        // the result goes beside the first
        const rights = workspace.require(Access).of(caller ? { caller } : {});
        if (!["write", "admin"].includes(rights(`${parentUri(file)}/a.png`))) return [];
        const t = await workspace.require(L10n).translator(ID);
        const submenu = { title: t("action.picture", "Picture"), icon: "image" };
        const files = [...uris];
        const offered: [string, string, string, Record<string, unknown>][] = [
          [
            t("action.convert", "Convert or Shrink…"),
            "chevrons-down-up",
            ConvertPictures.id,
            { files, choose: true },
          ],
          ...(files.length === 1
            ? ([
                [
                  t("action.edit", "Cut and Turn…"),
                  "scissors",
                  EditPicture.id,
                  { file, choose: true },
                ],
              ] satisfies [string, string, string, Record<string, unknown>][])
            : []),
          [
            t("action.watermark", "Add a Watermark…"),
            "signature",
            WatermarkPictures.id,
            { files, choose: true },
          ],
          [
            t("action.clean", "Copy without Place and Camera"),
            "eye-off",
            CleanPictures.id,
            { files },
          ],
        ];
        return offered.map(
          ([title, icon, command, args]): FileAction => ({
            title,
            icon,
            group: "new",
            submenu,
            command,
            args,
          }),
        );
      },
    }),
  });
