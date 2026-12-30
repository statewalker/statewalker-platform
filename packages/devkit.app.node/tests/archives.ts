// Archives of the tests made from a built one: with other code, or in the form that archives had
// before manifests had a version (2026-12), which stores and hosts still take.

import type { ArchiveHalf, StoredArchive } from "@statewalker/core.host";
import {
  archiveFile,
  archiveOf,
  type BuiltArchive,
  type FileRole,
} from "@statewalker/core.sdk/archive";

/** `archive` as fragment `id`, with the code of its files changed; `roles`: the files it keeps. */
export async function changed(
  { manifest, files }: BuiltArchive,
  id: string,
  change: (code: string) => string,
  { roles, imports }: { roles?: FileRole[]; imports?: string[] } = {},
): Promise<BuiltArchive> {
  const kept = manifest.files.filter((f) => !roles || roles.includes(f.role));
  const code: Record<string, string> = {};
  for (const { file } of kept) code[file] ??= change(files[file] as string);
  return {
    manifest: {
      ...manifest,
      id,
      files: await Promise.all(
        kept.map(async (f) => ({
          ...(await archiveFile(f.role, {
            code: code[f.file] as string,
            imports: imports ?? f.imports,
            optional: f.optional ?? [],
          })),
          file: f.file,
        })),
      ),
    },
    files: code,
  };
}

/** `built` in the earlier form: no `manifestVersion`, each module named `<half>.<hash>.js`, no
 * styles. */
export function earlierForm(built: BuiltArchive): StoredArchive {
  const { id, version, package: name, halves, bindings } = archiveOf(built.manifest);
  const files: StoredArchive["files"] = {};
  const named = (half: ArchiveHalf) => {
    const file = half.file.replace(".js", `.${half.hash}.js`);
    files[file] = built.files[half.file] as string;
    return { ...half, file };
  };
  return {
    manifest: {
      id,
      version,
      package: name,
      halves: {
        runtime: named(halves.runtime),
        ...(halves.server ? { server: named(halves.server) } : {}),
        ...(halves.client ? { client: named(halves.client) } : {}),
      },
      ...(bindings ? { bindings } : {}),
    },
    files,
  };
}
