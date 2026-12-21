// Every fragment of fragments/ builds alone into an archive against one shared-modules map
// (statewalker/statewalker-root#979; scripts/fragment-archives.ts, `pnpm run archives`): its
// runtime half imports only platform modules the map provides, and each half has its hash.
// Translation sidecars (`*.l10n`) are not archives of their own.

import { expect, test } from "vitest";
import {
  buildRepositoryArchives,
  isRuntimeBuiltin,
} from "../packages/devkit.app-shell.node/src/archive.js";
import { archiveFolders } from "../scripts/fragment-archives.js";

test("every fragment builds alone into an archive against the shared modules", async () => {
  const folders = archiveFolders();
  const { shared, archives, failures } = await buildRepositoryArchives(folders);
  expect(failures).toEqual([]);
  expect(archives.map((a) => a.folder)).toEqual(folders);
  for (const { manifest } of archives) {
    for (const i of manifest.halves.runtime.imports)
      expect(shared.specifiers.includes(i) || isRuntimeBuiltin(i), `${manifest.id}: ${i}`).toBe(
        true,
      );
    expect(manifest.halves.runtime.hash).toMatch(/^[0-9a-f]{16}$/);
  }
}, 600_000);
