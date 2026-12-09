// An application's baseline by id or by id and version range (statewalker/statewalker-root#628):
// `pickArchive` picks the catalog archive each entry installs, and the kernel refuses to remove a
// fragment the baseline names either way.
import { describe, expect, it } from "vitest";
import {
  archiveHash,
  type CatalogArchive,
  type FragmentFiles,
  installedFragmentsSlot,
  pickArchive,
} from "../src/index.js";
import { archive, fragment, newKernel } from "./helpers.js";

const FILES = "org.example.files";
const EDITOR = "org.example.editor";

/** A catalog entry with its archive's files. */
interface Served extends CatalogArchive {
  readonly files: FragmentFiles;
}

async function served(id: string, version: string, upgrade = false): Promise<Served> {
  const files = archive(fragment(id, { version }));
  return {
    id,
    version,
    hash: await archiveHash(files),
    path: `${id}-${version}.fragment.json`,
    ...(upgrade ? { upgrade } : {}),
    files,
  };
}

/** A catalog with several versions of each fragment, in no particular order. */
async function catalog(): Promise<Served[]> {
  return [
    await served(FILES, "0.1.0"),
    await served(FILES, "0.3.0"),
    await served(FILES, "0.1.4"),
    await served(FILES, "1.0.0", true),
    await served(EDITOR, "2.0.0"),
    await served(EDITOR, "2.1.0", true),
  ];
}

describe("pickArchive", () => {
  it("picks the highest version inside a range", async () => {
    const all = await catalog();
    expect(pickArchive(all, { id: FILES, range: "^0.1.0" })?.version).toBe("0.1.4");
    expect(pickArchive(all, { id: FILES, range: ">=0.1.0 <1.0.0" })?.version).toBe("0.3.0");
    // Never a version the catalog only offers as an upgrade: those are the user's to take, and a
    // boot installing one would undo the user's rollback.
    expect(pickArchive(all, { id: FILES, range: "*" })?.version).toBe("0.3.0");
    expect(pickArchive(all, { id: EDITOR, range: "^2.0.0" })?.version).toBe("2.0.0");
    expect(pickArchive(all, { id: EDITOR, range: "^2.1.0" })).toBeUndefined();
  });

  it("picks, for a plain id, the highest version the catalog serves as the fragment's own", async () => {
    const all = await catalog();
    expect(pickArchive(all, FILES)?.version).toBe("0.3.0");
    expect(pickArchive(all, EDITOR)?.version).toBe("2.0.0");
  });

  it("picks nothing outside the range, or for a fragment the catalog lacks", async () => {
    const all = await catalog();
    expect(pickArchive(all, { id: FILES, range: "^2.0.0" })).toBeUndefined();
    expect(pickArchive(all, "org.example.absent")).toBeUndefined();
    expect(pickArchive([], { id: FILES, range: "*" })).toBeUndefined();
  });

  it("refuses a range that is not a semver range", async () => {
    expect(() => pickArchive([], { id: FILES, range: "not a range" })).toThrow(/semver range/);
  });

  it("never picks an archive whose version is not semver", () => {
    const odd = { id: FILES, version: "latest", hash: "sha256:x", path: "x" };
    expect(pickArchive([odd], FILES)).toBeUndefined();
    expect(pickArchive([odd], { id: FILES, range: "*" })).toBeUndefined();
  });
});

describe("a baseline with ranges", () => {
  it("installs the highest catalog version matching each entry's range", async () => {
    const all = await catalog();
    const baseline = [{ id: FILES, range: "^0.1.0" }, EDITOR];
    const { kernel, slots } = newKernel({ baseline });
    await kernel.start();
    const picked = baseline.map((entry) => pickArchive(all, entry) as Served);
    for (const fragment of await kernel.install(picked.map((a) => a.files))) {
      await kernel.enable(fragment.id);
    }
    const installed = slots.getSnapshot(installedFragmentsSlot);
    expect(installed.get(FILES)?.manifest.version).toBe("0.1.4");
    expect(installed.get(FILES)?.archive).toBe(picked[0]?.hash);
    expect(installed.get(EDITOR)?.manifest.version).toBe("2.0.0");
    expect(installed.get(EDITOR)?.archive).toBe(picked[1]?.hash);
  });

  it("refuses to remove a fragment the baseline names with a range", async () => {
    const all = await catalog();
    const { kernel, slots } = newKernel({ baseline: [{ id: FILES, range: "^0.1.0" }] });
    await kernel.start();
    const files = pickArchive(all, { id: FILES, range: "^0.1.0" }) as Served;
    const other = pickArchive(all, EDITOR) as Served;
    await kernel.install([files.files, other.files]);
    await expect(kernel.remove(FILES)).rejects.toThrow(/baseline/);
    await kernel.remove(EDITOR);
    expect([...slots.getSnapshot(installedFragmentsSlot).keys()]).toEqual([FILES]);
  });
});
