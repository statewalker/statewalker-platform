// What the explorer shows of a document with versions, and offers on one
// (statewalker/statewalker-root#1075): its newest version, whether the file differs from it, its
// versions and Save a version. The first two take reading the document's repository and the
// whole file, so they are told in its details only, never in a list. For each caller as
// `versions` answers them: a change to a part hidden from them is not told.

import { provide, type Workspace } from "@statewalker/core.sdk";
import { FileActions, FileFields, FileStatus, type InfoAsked } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { DocumentFormat, ID, ShowVersions } from "./api.js";
import { differs } from "./commands.js";
import {
  currentParts,
  type Doc,
  documentOf,
  VersionStorage,
  withVersions,
  writes,
} from "./documents.js";
import type { Repository } from "./repository.js";
import { FILES } from "./texts.js";

const translator = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** What `say` tells of each document among `uris` that has versions. */
async function ofVersioned<T>(
  workspace: Workspace,
  uris: readonly string[],
  { caller, detailed }: InfoAsked,
  say: (versions: Repository, doc: Doc) => Promise<T | undefined>,
): Promise<Record<string, T>> {
  if (!detailed) return {};
  const documents = uris.filter(
    (uri) => workspace.resource(uri).path && workspace.resource(uri).get(DocumentFormat),
  );
  if (!documents.length) return {};
  const versions = workspace.requireFor(VersionStorage, caller);
  const told = await Promise.all(
    documents.map(async (uri) => {
      const doc = documentOf({ workspace, caller }, uri, "read");
      const said = await withVersions(versions, doc, (store) => say(store, doc));
      return said === undefined ? [] : [[uri, said] as const];
    }),
  );
  return Object.fromEntries(told.flat());
}

export const fileFields = () =>
  provide(FileFields, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, asked) {
        const t = await translator(workspace);
        const title = t("files.versions", FILES["files.versions"]);
        return ofVersioned(workspace, uris, asked, async (store) => {
          const newest = (await store.versions(1))?.saved[0];
          if (!newest) return undefined;
          const value = newest.name ? `${newest.number} · ${newest.name}` : String(newest.number);
          return [{ id: `${ID}/versions`, title, value }];
        });
      },
    }),
  });

export const fileStatus = () =>
  provide(FileStatus, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, asked) {
        const t = await translator(workspace);
        const text = (key: keyof typeof FILES) => t(key, FILES[key]);
        return ofVersioned(workspace, uris, asked, async (store, doc) => {
          const listed = await store.versions();
          if (!listed) return undefined;
          // a file that cannot be taken apart now has nothing to compare
          const now = await currentParts(doc).catch(() => undefined);
          if (!now || !(await differs(store, doc, now, listed.all[0]?.id))) return undefined;
          return [
            {
              severity: "changed" as const,
              word: text("files.changed"),
              text: text("files.changed.text"),
              run: {
                title: text("files.open"),
                command: ShowVersions.id,
                args: { uri: doc.uri },
              },
            },
          ];
        });
      },
    }),
  });

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }) {
        const [uri] = uris;
        if (!uri || uris.length > 1) return [];
        const resource = workspace.resource(uri);
        if (!resource.path || !resource.get(DocumentFormat)) return [];
        const t = await translator(workspace);
        // in the view, which asks for a name, saves the document's own edits first and shows the result
        const save = {
          title: t("files.save", FILES["files.save"]),
          icon: "save",
          group: "versions" as const,
          command: ShowVersions.id,
          args: { uri },
        };
        const show = {
          title: t("files.show", FILES["files.show"]),
          icon: "history",
          group: "versions" as const,
          command: ShowVersions.id,
          args: { uri },
        };
        return writes({ workspace, caller }, uri) ? [show, save] : [show];
      },
    }),
  });
