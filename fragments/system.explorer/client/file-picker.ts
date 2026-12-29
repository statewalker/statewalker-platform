// The files of every project, to open one by its name (File > Open File…, Ctrl+O): the page's
// picker, the files last opened here first.

import { type Picker, type PickerItem, recentFiles } from "@statewalker/core.shell.browser";
import { run } from "@statewalker/core.shell.browser/connection";
import { fileIconName } from "@statewalker/core.ui.view-shadcn";
import { childUri, decoded } from "@statewalker/system.files/addresses";
import { FindFiles, OpenResource } from "@statewalker/system.files/api";

type Projects = readonly {
  uri: string;
  name: string;
  paths: readonly string[];
  truncated: boolean;
}[];

/** The files as the picker's items: those of `recent` first, in its order, then by their path. A
 * file says its folder, and its project when there is more than one. One of `recent` that a
 * project has no room to list is there all the same. */
export function fileItems(projects: Projects, recent: readonly string[]): PickerItem[] {
  const at = new Map(recent.map((uri, i) => [uri, i]));
  return projects
    .flatMap(({ uri: root, name, paths, truncated }) =>
      [
        ...new Set([
          ...paths,
          ...(truncated ? recent : [])
            .filter((uri) => uri.startsWith(`${root}/`))
            .map((uri) => decoded(uri.slice(root.length + 1))),
        ]),
      ]
        .sort((a, b) => a.localeCompare(b))
        .map((path): PickerItem => {
          const uri = childUri(root, path);
          const cut = path.lastIndexOf("/");
          const folder = path.slice(0, Math.max(0, cut));
          return {
            id: uri,
            label: path.slice(cut + 1),
            detail: [...(projects.length > 1 ? [name] : []), ...(folder ? [folder] : [])].join("/"),
            icon: fileIconName(path),
            choose: { command: OpenResource.id, args: { uri } },
          };
        }),
    )
    .sort((a, b) => (at.get(a.id) ?? recent.length) - (at.get(b.id) ?? recent.length));
}

export const filePicker: Picker = {
  title: ["picker.files", "Files"],
  placeholder: ["picker.findFile", "Find a file"],
  items: async () => {
    const { projects } = await run(FindFiles, {});
    return {
      items: fileItems(projects, recentFiles()),
      note: projects.some((p) => p.truncated)
        ? ["picker.moreFiles", "A project has too many files: the deepest are not listed"]
        : undefined,
    };
  },
};
