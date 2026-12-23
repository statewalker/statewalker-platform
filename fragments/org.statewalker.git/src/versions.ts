// The versions git keeps, for the comparison of two of them (`VersionSource` of
// org.statewalker.compare): a file as a commit has it, `HEAD` the last one. For who may read the
// project's `.git` and the file.

import { type Ctx, provide } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Compare, type Side, VersionSource } from "@statewalker/fragment.compare/api";
import { ID } from "./api.js";
import { repositories } from "./file-status.js";
import { projectOf, withRepo } from "./repo.js";
import { TEXTS } from "./texts.js";

/** The last commit of the branch the files are on. */
const HEAD = "HEAD";

export const fileVersions = () =>
  provide(VersionSource, {
    level: "workspace",
    create: (workspace) => ({
      id: ID,
      async read(uri, version, { caller }) {
        const root = await repositories(workspace)(uri);
        if (!root) return undefined;
        const path = uri.slice(root.length + 1);
        return withRepo({ workspace, caller }, root, "read", async ({ git, visible }) => {
          if (!visible(path)) throw new AuthError(404, `Unknown file: ${uri}`);
          const { history } = git.workingCopy;
          const commit = version === HEAD ? await git.workingCopy.getHead() : version;
          let id = commit && (await history.commits.getTree(commit));
          for (const name of path.split("/")) {
            const entry = id && (await history.trees.getEntry(id, name));
            if (!entry) return undefined;
            id = entry.id;
          }
          const chunks = id && (await history.blobs.load(id));
          if (!chunks) return undefined;
          const parts: Uint8Array<ArrayBuffer>[] = [];
          for await (const chunk of chunks) parts.push(new Uint8Array(chunk));
          return new Uint8Array(await new Blob(parts).arrayBuffer());
        });
      },
    }),
  });

/** Whether this runtime can show a comparison. */
export const compares = ({ workspace }: Ctx) => Boolean(workspace.registry.command(Compare.id));

/** Opens the caller's comparison of the project's file `path`: the last commit and now. */
export async function compareWithHead(ctx: Ctx, project: string, path: string, page?: string) {
  const uri = `${projectOf(ctx, project).root}/${path}`;
  const before: Side = {
    uri,
    source: ID,
    version: HEAD,
    label: await ctx.t("changes.head", TEXTS["changes.head"]),
  };
  await ctx.runtime.run(Compare, { before, after: { uri }, ...(page ? { page } : {}) });
}
