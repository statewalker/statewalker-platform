// A document's versions side by side, in org.statewalker.compare where the runtime has it: the
// versions this fragment keeps (`VersionSource`), and the comparison of two of them.

import { type CommandScope, type Ctx, provide } from "@statewalker/core.sdk";
import { Compare, type Side, VersionSource } from "@statewalker/fragment.compare/api";
import { ID, ListVersions, MAX_VERSIONS } from "./api.js";
import { versionOf } from "./commands.js";
import { documentOf, VersionStorage } from "./documents.js";
import { TEXTS } from "./texts.js";

export const versionSource = () =>
  provide(VersionSource, {
    level: "workspace",
    create: (workspace) => ({
      id: ID,
      async read(uri, version, { caller }) {
        const versions = workspace.requireFor(VersionStorage, caller);
        const doc = documentOf({ workspace, caller }, uri, "read");
        return (await versionOf(versions, doc, version)).bytes;
      },
    }),
  });

/** Whether this runtime can show a comparison. */
export const compares = ({ workspace }: Pick<CommandScope, "workspace">) =>
  Boolean(workspace.registry.command(Compare.id));

/** Opens the caller's comparison of the version `from` with `to` (none: the document now). */
export async function showBeside(
  scope: Ctx,
  uri: string,
  { from, to, page }: { from: string; to?: string; page?: string },
) {
  const { versions } = await scope.runtime.run(ListVersions, { uri, max: MAX_VERSIONS });
  const number = await scope.t("versions.number", TEXTS["versions.number"], { n: "{n}" });
  const side = (id: string): Side => {
    const v = versions.find((v) => v.id === id);
    const label = v && (v.name ?? number.replace("{n}", String(v.number)));
    return { uri, source: ID, version: id, ...(label ? { label } : {}) };
  };
  await scope.runtime.run(Compare, {
    before: side(from),
    after: to ? side(to) : { uri },
    ...(page ? { page } : {}),
  });
}
