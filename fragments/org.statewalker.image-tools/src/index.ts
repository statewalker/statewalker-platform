// The image-tools fragment's runtime half: pictures converted and made smaller, cut and turned, parts
// of them hidden, marked, and copied without what the camera wrote. Each makes new files beside the old
// ones. Its server part (server.ts) has a Worker of its own work on each picture.

import { adapter, defineFragment, provide } from "@statewalker/core.sdk";
import { ImageTools } from "@statewalker/fragment.image/api";
import { answer } from "@statewalker/fragment.pdf-tools/tools";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { EditPicture, HideInPicture, ID } from "./api.js";
import { commands } from "./commands.js";
import { fileActions } from "./file-actions.js";
import { toolsHelp } from "./help.js";
import type { server } from "./server.js";
import { PictureWork, type PictureWorkApi } from "./tokens.js";

export default defineFragment({
  id: ID,
  title: "Picture Tools",
  requires: [FileContent, L10n, Workbench],
  bindings: { loader: "own" },
  // its server part asks for ranges of the files, and gives back what was made
  answer,
  contributes: [
    ...commands(),
    fileActions(),
    // the boxes drawn in the image viewer
    provide(ImageTools, {
      level: "workspace",
      create: (workspace) => ({
        async tools(mime) {
          if (!/^image\/(png|jpeg|webp)$/.test(mime)) return [];
          const t = await workspace.require(L10n).translator(ID);
          return [
            { label: t("action.hide", "Hide…"), command: HideInPicture.id },
            { label: t("action.cut", "Cut to This…"), command: EditPicture.id, one: true },
          ];
        },
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => toolsHelp }) }),
    // its server part, as the runtime: what it is lent was read as the caller
    adapter<PictureWorkApi, typeof server>(PictureWork, (f) => {
      const runtime = f.asRuntime();
      return { run: (file, job) => runtime.server.run(file, job) };
    }),
  ],
});
