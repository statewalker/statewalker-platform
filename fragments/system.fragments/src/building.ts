// The way a builder of fragments writes what it builds (`FragmentBuilds`, statewalker/
// statewalker-root#966), in the runtime half: the repository's folder lent to the server part, the
// builds in use named to it, and a new build taken at once where the owner runs that repository's
// development builds.

import { Fragments, provide, type Workspace } from "@statewalker/core.sdk";
import { readManifest } from "@statewalker/core.sdk/archive";
import {
  type BuildsPlace,
  FragmentBuilds,
  type FragmentBuildsApi,
  FragmentsChanged,
  ID,
} from "./api.js";
import type { Source } from "./halves.js";
import { sha256 } from "./names.js";
import { lend, lent, workOf } from "./repositories.js";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function buildsOf(workspace: Workspace): FragmentBuildsApi {
  const at = <T>({ uri, files }: BuildsPlace, use: (source: Source) => Promise<T>): Promise<T> =>
    lend(files, (token) => use({ uri, files: token }));
  const work = () => workOf(workspace);
  const read: FragmentBuildsApi["read"] = (place, name) =>
    at(place, async (source) => lent(await work().stored(source, name)));

  /** The builds of `uri` that this runtime runs, or goes back to. */
  const used = async (uri: string) =>
    (await workspace.require(Fragments).list()).flatMap(({ id, installed }) =>
      [installed?.origin, installed?.previous?.origin].flatMap((origin) =>
        origin?.repository === uri ? [{ id, ...origin }] : [],
      ),
    );

  return {
    read,
    write: (place, text) => at(place, async (source) => lent(await work().store(source, text))),
    async commit(place, { files, manifest: text }) {
      const running = await used(place.uri);
      const commits = running.map((r) => r.commit);
      const { id, commit } = await at(place, async (source) =>
        lent(await work().commit(source, files, text, commits, ID)),
      );
      workspace.publish(FragmentsChanged, {});
      const now = running.find((r) => r.id === id && r.development);
      if (!now || now.commit === commit) return { commit };
      try {
        const manifest = readManifest(JSON.parse(text));
        const contents: Record<string, string> = {};
        for (const { file } of manifest.files)
          contents[file] ??= (await read(place, files[file] ?? "")) ?? "";
        const origin = { repository: place.uri, commit, manifest: await sha256(text) };
        await workspace
          .require(Fragments)
          .install([
            { archive: { manifest, files: contents }, origin: { ...origin, development: true } },
          ]);
        return { commit };
      } catch (e) {
        return { commit, refused: messageOf(e) };
      }
    },
    newest: (place) =>
      at(place, async (source) => {
        const [build] = lent(await work().shelf(source)).builds;
        return build && { id: build.id, version: build.version, commit: build.commit };
      }),
    release: (place, source, by) =>
      at(place, async (lentAs) => {
        const { id, version, commit } = lent(await work().release(lentAs, source, by));
        workspace.publish(FragmentsChanged, {});
        return { id, version, commit };
      }),
  };
}

export const fragmentBuilds = () =>
  provide(FragmentBuilds, { level: "workspace", create: buildsOf });
