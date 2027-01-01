// What the explorer's menus offer on PDFs: to join several, to split one or arrange its pages.

import { Access, parentUri, provide } from "@statewalker/core.sdk";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ArrangePages, ID, MAX_FILES, MergePdfs, SplitPdf } from "./api.js";

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }) {
        const [file] = uris;
        if (!file || uris.length > MAX_FILES || !uris.every((uri) => /\.pdf$/i.test(uri)))
          return [];
        // the result goes beside the first
        const rights = workspace.require(Access).of(caller ? { caller } : {});
        if (!["write", "admin"].includes(rights(`${parentUri(file)}/a.pdf`))) return [];
        const t = await workspace.require(L10n).translator(ID);
        const submenu = { title: t("action.pdf", "PDF"), icon: "file-text" };
        const offered: [string, string, string, Record<string, unknown>][] =
          uris.length > 1
            ? [[t("action.merge", "Merge PDFs…"), "files", MergePdfs.id, { files: [...uris] }]]
            : [
                [t("action.arrange", "Arrange Pages…"), "list-ordered", ArrangePages.id, { file }],
                [t("action.split", "Split…"), "scissors", SplitPdf.id, { file }],
              ];
        return offered.map(
          ([title, icon, command, args]): FileAction => ({
            title,
            icon,
            group: "new",
            submenu,
            command,
            args: { ...args, choose: true },
          }),
        );
      },
    }),
  });
