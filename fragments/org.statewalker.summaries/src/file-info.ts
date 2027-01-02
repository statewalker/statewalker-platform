// What the properties of a file or a folder say of it: its summary, where there is one. Never in a
// list's row: a summary is a few sentences.

import { provide } from "@statewalker/core.sdk";
import { FileFields } from "@statewalker/system.files/api";
import { ID } from "./api.js";
import { summariesAt } from "./overview.js";
import { sayIn } from "./texts.js";

export const fileFields = () =>
  provide(FileFields, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, { caller, detailed }) {
        if (!detailed) return {};
        const title = (await sayIn(workspace))("file.summary");
        return Object.fromEntries(
          Object.entries(await summariesAt(workspace, uris, caller)).map(([uri, value]) => [
            uri,
            [{ id: `${ID}/summary`, title, value }],
          ]),
        );
      },
    }),
  });
