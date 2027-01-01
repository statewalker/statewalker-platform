// The files by their names, for what finds a person's things (the workbench's `Findable`): the
// words of the query in a file's path, those whose name starts with it first.

import { childUri, provide } from "@statewalker/core.sdk";
import { Findable, type FoundThing } from "@statewalker/system.workbench/api";
import { FILES_FOUND, FindFiles, ID, OpenResource } from "./api.js";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const findable = () =>
  provide(Findable, {
    level: "workspace",
    create: () => ({
      id: FILES_FOUND,
      find: async ({ run, texts }, query, limit) => {
        const wanted = plain(query);
        const words = wanted.split(/\s+/);
        const { projects } = await run(FindFiles, {});
        const kind = (await texts(ID))("found.kind", "File");
        return projects
          .flatMap(({ uri, name, paths }) =>
            paths.flatMap((path) => {
              const title = path.slice(path.lastIndexOf("/") + 1);
              const [whole, label] = [plain(`${name}/${path}`), plain(title)];
              if (!words.every((word) => whole.includes(word))) return [];
              const at = label.indexOf(wanted);
              const thing: FoundThing = {
                title,
                kind,
                icon: "file",
                detail: `${name}/${path.slice(0, -title.length)}`.replace(/\/$/, ""),
                command: OpenResource.id,
                args: { uri: childUri(uri, path) },
              };
              return [{ rank: at === 0 ? 0 : at > 0 ? 1 : 2, thing }];
            }),
          )
          .sort((a, b) => a.rank - b.rank)
          .slice(0, limit)
          .map(({ thing }) => thing);
      },
    }),
  });
