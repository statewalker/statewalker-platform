// What the explorer's menus offer: on a folder, a page or a text kept in it; on a file made from a
// page, reading it again.

import { Access, provide, type Workspace } from "@statewalker/core.sdk";
import { type FileAction, FileActions, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { AddPage, AddText, ID, ReadAgain } from "./api.js";
import { keptOf } from "./kept.js";

/** Where the properties of a kept page end at the latest, in bytes. */
const TOP = 8192;

async function topOf(workspace: Workspace, uri: string, caller: string | undefined) {
  const { mount, path } = workspace.resource(uri);
  const project = mount.get(ProjectFiles);
  const files = caller ? project?.as(caller) : project?.files;
  const decoder = new TextDecoder();
  let text = "";
  for await (const bytes of files?.read(`/${path}`, { length: TOP }) ?? [])
    text += decoder.decode(bytes, { stream: true });
  return text;
}

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }) {
        const [uri] = uris;
        if (!uri || uris.length > 1) return [];
        const { mount, path } = workspace.resource(uri);
        const rights = workspace.require(Access).of(caller ? { caller } : {});
        if (!["write", "admin"].includes(rights(path ? uri : mount.root))) return [];
        const t = await workspace.require(L10n).translator(ID);
        if (/\.md$/i.test(path)) {
          const kept = keptOf(await topOf(workspace, uri, caller).catch(() => ""));
          return kept
            ? [
                {
                  title: t("action.again", "Read the Page Again"),
                  icon: "refresh-cw",
                  group: "change",
                  command: ReadAgain.id,
                  args: { uri },
                },
              ]
            : [];
        }
        const kind = path
          ? (
              await mount
                .get(ProjectFiles)
                ?.files.stats(`/${path}`)
                .catch(() => undefined)
            )?.kind
          : "directory";
        if (kind !== "directory") return [];
        return [
          {
            title: t("action.page", "Add a Web Page…"),
            icon: "globe",
            group: "new",
            command: AddPage.id,
            args: { folder: uri },
          },
          {
            title: t("action.text", "Add Pasted Text…"),
            icon: "clipboard-paste",
            group: "new",
            command: AddText.id,
            args: { folder: uri },
          },
        ] satisfies FileAction[];
      },
    }),
  });
