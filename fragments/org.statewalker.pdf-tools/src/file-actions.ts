// What the explorer's menus offer on PDFs: to join several, to take one
// apart, make it smaller or draw its pages; and on pictures, to make a PDF of them.

import { Access, parentUri, provide } from "@statewalker/core.sdk";
import { TextRecognition } from "@statewalker/fragment.ocr/api";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  ArrangePages,
  CompressPdf,
  FillForm,
  ID,
  MAX_FILES,
  MakeSearchable,
  MergePdfs,
  PagesToPictures,
  PicturesToPdf,
  ProtectPdf,
  RedactPdf,
  SignPdf,
  SplitPdf,
  UnprotectPdf,
} from "./api.js";

type Offered = [title: string, icon: string, command: string, args: Record<string, unknown>];
const searchable = (title: string, file: string): Offered => [
  title,
  "scan-text",
  MakeSearchable.id,
  { file },
];
/** Those on passwords ask in any case, and a scan needs no answer. */
const ASKS_NOTHING = new Set([ProtectPdf.id, UnprotectPdf.id, MakeSearchable.id]);

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }) {
        const [file] = uris;
        if (!file || uris.length > MAX_FILES) return [];
        const all = (kind: RegExp) => uris.every((uri) => kind.test(uri));
        const pictures = all(/\.(png|jpe?g)$/i);
        if (!pictures && !all(/\.pdf$/i)) return [];
        // the result goes beside the first
        const rights = workspace.require(Access).of(caller ? { caller } : {});
        if (!["write", "admin"].includes(rights(`${parentUri(file)}/a.pdf`))) return [];
        const t = await workspace.require(L10n).translator(ID);
        const submenu = { title: t("action.pdf", "PDF"), icon: "file-text" };
        const files = [...uris];
        const offered: Offered[] = pictures
          ? [[t("action.bind", "Pictures to PDF…"), "file-text", PicturesToPdf.id, { files }]]
          : files.length > 1
            ? [[t("action.merge", "Merge PDFs…"), "files", MergePdfs.id, { files }]]
            : [
                [t("action.arrange", "Arrange Pages…"), "list-ordered", ArrangePages.id, { file }],
                [t("action.split", "Split…"), "scissors", SplitPdf.id, { file }],
                [t("action.compress", "Compress…"), "chevrons-down-up", CompressPdf.id, { file }],
                [t("action.draw", "Pages to Pictures…"), "image", PagesToPictures.id, { file }],
                ...(workspace.registry.has(TextRecognition.id)
                  ? [searchable(t("action.searchable", "Make Searchable"), file)]
                  : []),
                [t("action.fill", "Fill Form…"), "text-cursor-input", FillForm.id, { file }],
                [t("action.sign", "Place a Signature…"), "signature", SignPdf.id, { file }],
                [t("action.redact", "Black Out…"), "eraser", RedactPdf.id, { file }],
                [t("action.protect", "Protect…"), "lock", ProtectPdf.id, { file }],
                [
                  t("action.unprotect", "Copy without Password…"),
                  "copy",
                  UnprotectPdf.id,
                  { file },
                ],
              ];
        return offered.map(
          ([title, icon, command, args]): FileAction => ({
            title,
            icon,
            group: "new",
            submenu,
            command,
            args: ASKS_NOTHING.has(command) ? args : { ...args, choose: true },
          }),
        );
      },
    }),
  });
