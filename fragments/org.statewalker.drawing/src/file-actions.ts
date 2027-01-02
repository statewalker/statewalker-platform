// What a folder's menu has: a new drawing in it.

import { Access, provide, type Workspace } from "@statewalker/core.sdk";
import { type AskedBy, FileActions, ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, NewDrawing } from "./api.js";

/** Whether `uris` are one folder that the caller may make a file in. */
export async function isPlace(workspace: Workspace, uris: readonly string[], { caller }: AskedBy) {
  const [uri, ...others] = uris;
  if (!uri || others.length) return false;
  const { mount, path } = workspace.resource(uri);
  const its = mount.get(ProjectFiles);
  if (!its || its.readOnly) return false;
  const may = caller ? workspace.require(Access).of({ caller })(uri) : "admin";
  if (may !== "write" && may !== "admin") return false;
  return !path || (await its.files.stats(`/${path}`))?.kind === "directory";
}

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace: Workspace) => ({
      async offer(uris, by) {
        const [uri] = uris;
        if (!uri || !(await isPlace(workspace, uris, by))) return [];
        const t = await workspace.require(L10n).translator(ID);
        return [
          {
            title: t("action.new", "New Drawing"),
            icon: "shapes",
            group: "new",
            command: NewDrawing.id,
            args: { folder: uri },
          },
        ];
      },
    }),
  });
