// A project's scripts as a Worker of their own (statewalker/statewalker-root#1167): its modules, its
// configuration, and the data that may come along. Whoever writes the folder adds the pages.

import type { ProjectManifest } from "@statewalker/core.sdk";
import type { StandaloneScripts } from "../api.js";
import worker from "../generated/standalone.js";
import { contextModule, SCRIPTS_MODULE } from "../harness.js";
import { pageOf } from "../page.js";
import type { BuildingApi } from "../scripts.js";
import type { Followed } from "../server.js";
import { type App, ASSETS, CLASS, DATA, FILES, OBJECT, sourceKey, TABLES } from "./exported.js";

/** How often a Worker is woken so that its schedules go on after it was deployed. */
const WAKE = "0 * * * *";

export async function standalone(
  building: BuildingApi,
  uri: string,
  manifest: ProjectManifest | undefined,
  { triggers, limits }: Followed,
  { files, output, data }: Parameters<import("../api.js").ReleasesApi["standalone"]>[1],
): Promise<StandaloneScripts | undefined> {
  const its = await building.portable(uri);
  if (!its) return undefined;
  const { variables, secrets, sources, version, scheduled } = its;
  const { words, codes } = JSON.parse(its.notes) as Pick<App, "words" | "codes">;
  const schedules = triggers.filter((t) => scheduled?.includes(t.file));
  const page = pageOf(manifest);
  const blobs = data
    ? (await building.blobs(uri)).map((key, i) => ({ key, file: `blobs/${i + 1}` }))
    : [];
  const app: App = {
    scripts: version.files,
    ...(page && version.files.includes(page) && { page }),
    schedules,
    limits: { seconds: limits.seconds, minutes: limits.minutes },
    variables: Object.keys(variables),
    secrets,
    sources,
    words,
    codes,
    files,
    output,
    ...(data && { data: { blobs, made: its.made } }),
  };
  const keyed = Object.entries(sources).filter(([, to]) => "key" in to && to.key);
  return {
    modules: {
      "worker.js": worker,
      "context.js": contextModule(),
      [SCRIPTS_MODULE]: `${its.code}\n//# sourceMappingURL=${SCRIPTS_MODULE}.map\n`,
      [`${SCRIPTS_MODULE}.map`]: its.map,
      "app.js": `export default ${JSON.stringify(app, null, 2)};\n`,
    },
    main: "worker.js",
    config: {
      upload_source_maps: true,
      assets: { binding: ASSETS, run_worker_first: true, html_handling: "none" },
      durable_objects: { bindings: [{ name: OBJECT, class_name: CLASS }] },
      migrations: [{ tag: "v1", new_sqlite_classes: [CLASS] }],
      vars: variables,
      ...(schedules.length && { triggers: { crons: [WAKE] } }),
    },
    secrets: [...secrets, ...keyed.map(([name]) => sourceKey(name))],
    files: FILES,
    data: dataOf(building, uri, data ? blobs : undefined),
    without: {
      commands: its.commands,
      ai: its.ai,
      folders: Object.entries(sources).flatMap(([name, { kind }]) =>
        kind === "folder" ? [name] : [],
      ),
    },
  };
}

/** One file at a time: they may be large. */
async function* dataOf(
  building: BuildingApi,
  uri: string,
  blobs: { key: string; file: string }[] | undefined,
) {
  if (!blobs) return;
  const tables = JSON.stringify(await building.tables(uri));
  yield { path: TABLES, bytes: new TextEncoder().encode(tables) };
  for (const { key, file } of blobs)
    yield { path: `${DATA}/${file}`, bytes: (await building.blob(uri, key)) ?? new Uint8Array() };
}
