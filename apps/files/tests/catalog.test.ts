// The app's catalog as `pnpm run build` writes it (statewalker/statewalker-root#628): one archive
// per fragment, packed by fragment-build and listed in `dist/archives/index.json` by id, version,
// hash and path; each archive's files are the folder the browser installs and loads code from,
// and a kernel installs the archives the baseline's ranges pick.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  archiveHash,
  type BaselineEntry,
  baselineId,
  type CatalogArchive,
  createKernel,
  type FragmentManifest,
  installedFragmentsSlot,
  parseJsonc,
  pickArchive,
} from "@statewalker/kernel-legacy.core";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const ARCHIVES = join(ROOT, "dist", "archives");

interface Entry extends CatalogArchive {
  readonly root: string;
}

const application = JSON.parse(readFileSync(join(ROOT, "application.json"), "utf8")) as {
  baseline: BaselineEntry[];
};
const platform = JSON.parse(readFileSync(join(ROOT, "platform.json"), "utf8")) as {
  version: string;
};

let catalog: Entry[];
/** Each archive's files, by its path. */
const files = new Map<string, Record<string, string>>();
beforeAll(() => {
  if (!existsSync(join(ARCHIVES, "index.json"))) {
    throw new Error(`no build in ${ARCHIVES}: run \`pnpm run build\` in apps/files first`);
  }
  catalog = JSON.parse(readFileSync(join(ARCHIVES, "index.json"), "utf8")).archives;
  for (const entry of catalog) {
    const document = JSON.parse(readFileSync(join(ARCHIVES, entry.path), "utf8")) as {
      hash: string;
      files: Record<string, string>;
    };
    expect(document.hash).toBe(entry.hash);
    files.set(entry.path, document.files);
  }
});

describe("the app's catalog", () => {
  it("lists one archive per fragment, by id, version, hash and path", () => {
    const ids = JSON.parse(readFileSync(join(ARCHIVES, "index.json"), "utf8")).fragments;
    expect(catalog.map((a) => a.id).sort()).toEqual([...ids].sort());
    for (const entry of catalog) {
      expect(entry.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(entry.path).toBe(`${entry.id}-${entry.version}.fragment.json`);
    }
  });

  it("names each archive by the hash of its files, which are the folder the browser loads", async () => {
    for (const entry of catalog) {
      const archived = files.get(entry.path) as Record<string, string>;
      expect(await archiveHash(archived)).toBe(entry.hash);
      expect(archived["fragment.jsonc"]).toBeDefined();
      for (const [path, text] of Object.entries(archived)) {
        expect(readFileSync(join(ARCHIVES, entry.root, path), "utf8")).toBe(text);
      }
    }
  });

  it("gives every baseline entry an archive in its range, which a kernel installs", async () => {
    const picked = application.baseline.map((entry) => {
      const archive = pickArchive(catalog, entry);
      expect(archive, baselineId(entry)).toBeDefined();
      return archive as Entry;
    });
    const archives = picked.map((entry) => files.get(entry.path) as Record<string, string>);
    const bindings = new Set<string>();
    for (const archive of archives) {
      const manifest = parseJsonc(archive["fragment.jsonc"] ?? "").value as FragmentManifest;
      for (const binding of manifest.bindings ?? []) bindings.add(binding);
    }
    const kernel = createKernel({
      platform: { version: platform.version, bindings: [...bindings] },
      baseline: application.baseline,
    });
    await kernel.start();
    for (const fragment of await kernel.install(archives)) await kernel.enable(fragment.id);
    const installed = kernel.slots.getSnapshot(installedFragmentsSlot);
    for (const entry of picked) {
      expect(installed.get(entry.id)?.manifest.version).toBe(entry.version);
      expect(installed.get(entry.id)?.archive).toBe(entry.hash);
    }
  });
});
