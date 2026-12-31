// The versions git keeps, for the comparison of two of them (`VersionSource` of
// org.statewalker.compare): a file as a commit has it, `HEAD` the last one. For who may read the
// project's `.git` and the file.

import { Access, type Ctx, childUri, pathIn, provide, type Workspace } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Compare, type Side, VersionSource } from "@statewalker/fragment.compare/api";
import { FileBaseline } from "@statewalker/system.files/api";
import { ID, ListCommitFiles } from "./api.js";
import { checkpointOf, readCheckpoint } from "./checkpoints.js";
import { repositories } from "./file-status.js";
import { GIT_DIR, projectOf } from "./project.js";
import { withRepo } from "./repositories.js";
import { TEXTS } from "./texts.js";

/** The last commit of the branch the files are on. */
const HEAD = "HEAD";
/** The version of a file before the first commit: none. */
const NO_COMMIT = "none";
/** A longer file gets no change bars (bytes). */
const MAX_BASELINE = 500_000;

/** The bytes of the file at `uri`, in the repository at `root`, as `version` has it. */
function versionOf(
  workspace: Workspace,
  root: string,
  uri: string,
  version: string,
  caller: string | undefined,
) {
  const path = pathIn(root, uri) ?? "";
  return withRepo({ workspace, caller }, root, "read", async (repo) => {
    if (!repo.visible(path)) throw new AuthError(404, `Unknown file: ${uri}`);
    if (version === NO_COMMIT) return undefined;
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const take = (part: Uint8Array) => void parts.push(new Uint8Array(part));
    if (!(await repo.run("file", { path, version }, { take }))) return undefined;
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  });
}

export const fileVersions = () =>
  provide(VersionSource, {
    level: "workspace",
    create: (workspace) => ({
      id: ID,
      async read(uri, version, { caller }) {
        const checkpoint = checkpointOf(version);
        if (checkpoint) return readCheckpoint(workspace, uri, checkpoint, caller);
        const root = await repositories(workspace)(uri);
        return root ? versionOf(workspace, root, uri, version, caller) : undefined;
      },
    }),
  });

/** The last commit's text of a file, for the editor's change bars: none of a file no commit has, of
 * a binary or a long one. */
export const fileBaselines = () =>
  provide(FileBaseline, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, { caller }) {
        const out: Record<string, string> = {};
        const access = caller ? workspace.require(Access).of({ caller }) : undefined;
        for (const uri of uris) {
          const root = await repositories(workspace)(uri);
          if (!root || access?.(childUri(root, GIT_DIR)) === "hidden") continue;
          const bytes = await versionOf(workspace, root, uri, HEAD, caller);
          if (!bytes || bytes.length > MAX_BASELINE || bytes.includes(0)) continue;
          out[uri] = new TextDecoder().decode(bytes);
        }
        return out;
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
