// The versions git keeps, for the comparison of two of them (`VersionSource` of
// org.statewalker.compare): a file as a commit has it, `HEAD` the last one. For who may read the
// project's `.git` and the file.

import { type Ctx, childUri, pathIn, provide } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Compare, type Side, VersionSource } from "@statewalker/fragment.compare/api";
import { ID, ListCommitFiles } from "./api.js";
import { repositories } from "./file-status.js";
import { projectOf } from "./project.js";
import { withRepo } from "./repositories.js";
import { TEXTS } from "./texts.js";

/** The last commit of the branch the files are on. */
const HEAD = "HEAD";
/** The version of a file before the first commit: none. */
const NO_COMMIT = "none";

export const fileVersions = () =>
  provide(VersionSource, {
    level: "workspace",
    create: (workspace) => ({
      id: ID,
      async read(uri, version, { caller }) {
        const root = await repositories(workspace)(uri);
        if (!root) return undefined;
        const path = pathIn(root, uri) ?? "";
        return withRepo({ workspace, caller }, root, "read", async (repo) => {
          if (!repo.visible(path)) throw new AuthError(404, `Unknown file: ${uri}`);
          if (version === NO_COMMIT) return undefined;
          const parts: Uint8Array<ArrayBuffer>[] = [];
          const take = (part: Uint8Array) => void parts.push(new Uint8Array(part));
          if (!(await repo.run("file", { path, version }, { take }))) return undefined;
          return new Uint8Array(await new Blob(parts).arrayBuffer());
        });
      },
    }),
  });

/** Whether this runtime can show a comparison. */
export const compares = ({ workspace }: Ctx) => Boolean(workspace.registry.command(Compare.id));

/** Opens the caller's comparison of the project's file `path` before and after `commit`. A file the
 * commit added has no before, one it deleted no after; a renamed one is compared with what it
 * was. */
export async function compareInCommit(
  ctx: Ctx,
  project: string,
  path: string,
  commit: string,
  page?: string,
) {
  const { root } = projectOf(ctx, project);
  const { files, parent } = await ctx.runtime.run(ListCommitFiles, { project, id: commit });
  const from = files.find((f) => f.path === path)?.from ?? path;
  const side = (at: string, version: string): Side => ({
    uri: childUri(root, at),
    source: ID,
    version,
    label: version.slice(0, 7),
  });
  await ctx.runtime.run(Compare, {
    // (a first commit has no parent: the file as no commit has it)
    before: parent ? side(from, parent) : { ...side(from, NO_COMMIT), label: "∅" },
    after: side(path, commit),
    ...(page ? { page } : {}),
  });
}

/** Opens the caller's comparison of the project's file `path`: the last commit and now. */
export async function compareWithHead(ctx: Ctx, project: string, path: string, page?: string) {
  const uri = childUri(projectOf(ctx, project).root, path);
  const before: Side = {
    uri,
    source: ID,
    version: HEAD,
    label: await ctx.t("changes.head", TEXTS["changes.head"]),
  };
  await ctx.runtime.run(Compare, { before, after: { uri }, ...(page ? { page } : {}) });
}
