// What a release holds: the built pages and the project's own files, those that its scripts may read.
// Left out are names that begin with a dot, installed packages, and what a path rule hides from some
// member or agent who sees the deployment.

import type { ProjectManifest } from "@statewalker/core.sdk";
import { Access, type Ctx, childUri, type ProjectData } from "@statewalker/core.sdk";
import { outputFolder } from "@statewalker/fragment.build/api";
import { BUILT_NATURE } from "@statewalker/fragment.scripts/api";
import { Natures, ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { MAX_BYTES, MAX_FILES } from "./api.js";

export const MANIFEST = "/.project/manifest.json";

/** A project's setting of the search: a deployment repeats what its project has. Not of one whose
 * scripts ask the model: they answer from its documents, which the search finds for them. */
const NOT_SEARCHED = { "org.statewalker.search/indexed": false };

/** The manifest of a deployment: what its scripts and its pages need of the project's. No builder
 * and no nature but the scripts' takes it. Its name is not the project's: a command or a list that
 * names one means one. */
export async function manifestOf(ctx: Ctx, name: string, from: ProjectManifest = {}) {
  const { builders: _, natures: __, settings, ...rest } = from;
  const { natures } = await ctx.runtime.run(Natures, {});
  const off = Object.fromEntries(natures.map(({ id }) => [id, false]));
  return {
    ...rest,
    name: `${name} (deployed)`,
    natures: { ...off, [BUILT_NATURE]: true },
    settings: { ...(settings as object | undefined), ...(!asksAi(from) && NOT_SEARCHED) },
  };
}

const asksAi = ({ scripts }: ProjectManifest) =>
  (scripts as { ai?: unknown } | undefined)?.ai === true;

export class TooLarge extends Error {}

/** Copies the project into `to`, which is shown at `uri`, but for the paths in `leave`; answers how much, and whether there is a built page. */
export async function fill(
  { workspace }: Ctx,
  project: ProjectData,
  to: FilesApi,
  uri: string,
  leave: readonly string[] = [],
) {
  const { mount, path: root } = workspace.resource(project.uri);
  const { files: from } = mount.require(ProjectFiles);
  const access = workspace.require(Access);
  const output = outputFolder(project);
  let [files, bytes, pages] = [0, 0, false];
  const walk = async (folder: string) => {
    for await (const entry of from.list(`/${[root, folder].filter(Boolean).join("/")}`)) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      const builds = path === output || output.startsWith(`${path}/`);
      const inside = path.startsWith(`${output}/`);
      if (!builds && !inside && (entry.name.startsWith(".") || entry.name === "node_modules"))
        continue;
      if (access.hides?.(childUri(project.uri, path), uri)) continue;
      if (entry.kind === "directory") {
        await walk(path);
        continue;
      }
      if (leave.includes(path)) continue;
      if (++files > MAX_FILES || bytes + (entry.size ?? 0) > MAX_BYTES) throw new TooLarge();
      pages ||= inside;
      await to.write(
        `/${path}`,
        (async function* () {
          for await (const part of from.read(entry.path)) {
            bytes += part.length;
            if (bytes > MAX_BYTES) throw new TooLarge();
            yield part;
          }
        })(),
      );
    }
  };
  await walk("");
  return { files, bytes, pages };
}
