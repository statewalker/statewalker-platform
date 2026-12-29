// Every fragment of fragments/ builds alone into an archive against one shared-modules map
// (statewalker/statewalker-root#979; scripts/fragment-archives.ts, `pnpm run archives`): its
// manifest is valid against the published JSON Schema, and its files import only what a host and a
// page provide.
// Translation sidecars (`*.l10n`) are not archives of their own. The archives go to a temporary
// folder: a fragment's dist/ is what npm publishes, and an archive's bundled code is not part of it.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { expect, onTestFinished, test } from "vitest";
import { isHostSpecifier, PAGE_SPECIFIERS } from "../packages/core.sdk/src/archive.js";
import schema from "../packages/core.sdk/src/fragment.schema.json" with { type: "json" };
import {
  buildRepositoryArchives,
  isRuntimeBuiltin,
} from "../packages/devkit.app.node/src/archive.js";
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
  // the published schema, by another validator than a host's
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
  for (const { manifest, dir } of archives) {
    validate(JSON.parse(readFileSync(join(dir, "fragment.json"), "utf8")));
    expect(validate.errors ?? [], manifest.id).toEqual([]);
    for (const { role, imports } of manifest.files)
      for (const i of imports) {
        const provided =
          role === "client"
            ? (PAGE_SPECIFIERS as readonly string[]).includes(i)
            : isHostSpecifier(i)
              ? shared.specifiers.includes(i)
              : isRuntimeBuiltin(i);
        expect(provided, `${manifest.id}, ${role}: ${i}`).toBe(true);
      }
    // styles, when it has views of its own
    const roles = manifest.files.map((f) => f.role);
    expect(roles.includes("styles"), manifest.id).toBe(roles.includes("client"));
  }
}, 600_000);
