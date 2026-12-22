// Every fragment of fragments/ builds alone into an archive against one shared-modules map
// (statewalker/statewalker-root#979; scripts/fragment-archives.ts, `pnpm run archives`): its
// runtime half imports only platform modules the map provides, and each half has its hash.
// Translation sidecars (`*.l10n`) are not archives of their own. The archives go to a temporary
// folder: a fragment's dist/ is what npm publishes, and an archive's bundled code is not part of it.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import {
  buildRepositoryArchives,
  isRuntimeBuiltin,
} from "../packages/devkit.app-shell.node/src/archive.js";
import { archiveFolders } from "../scripts/fragment-archives.js";

test("every fragment builds alone into an archive against the shared modules", async () => {
  const folders = archiveFolders();
  const out = mkdtempSync(join(tmpdir(), "fragment-archives-"));
  onTestFinished(() => rmSync(out, { recursive: true, force: true }));
  const { shared, archives, failures } = await buildRepositoryArchives(folders, {
    out: (folder) => join(out, basename(folder)),
  });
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
