// The archive a boot installs again for a recorded fragment (statewalker/statewalker-root#262): the
// one the profile keeps only when an upgrade or a rollback left it; otherwise the catalog's, so an
// update of the app that brings a fragment's new version reaches the user.
import { describe, expect, it } from "vitest";
import { type CatalogIndex, catalogRoots, reinstallFromProfile } from "../src/archive-choice.js";

const record = (version: string, upgrade?: boolean) => ({
  version,
  archive: `sha256:${version}`,
  enabled: true,
  ...(upgrade
    ? { upgrade: { from: { version: "0.1.0", archive: "sha256:0.1.0" }, migrations: [] } }
    : {}),
});

describe("reinstallFromProfile", () => {
  it("takes the catalog's archive when the record has its version", () => {
    expect(reinstallFromProfile(record("0.1.0"), "0.1.0", [])).toBe(false);
  });
  it("takes the profile's archive after an upgrade, or for a version the catalog offers as one", () => {
    expect(reinstallFromProfile(record("0.2.0", true), "0.1.0", [])).toBe(true);
    expect(reinstallFromProfile(record("0.2.0"), "0.1.0", ["0.2.0", "0.3.0"])).toBe(true);
  });
  it("takes the catalog's archive when the app ships a new version of the fragment itself", () => {
    expect(reinstallFromProfile(record("0.1.0"), "0.2.0", [])).toBe(false);
  });
  it("takes the catalog's archive for a fragment never recorded", () => {
    expect(reinstallFromProfile(undefined, "0.1.0", [])).toBe(false);
  });
});

// The archive a baseline entry installs, from the catalog the build lists in archives/index.json
// (statewalker/statewalker-root#628): the highest version inside a range, the catalog's own for a
// plain id, and each version's code from its own folder.
describe("catalogRoots", () => {
  const base = new URL("https://app.example/");
  const ID = "org.example.files";
  const entry = (version: string, root: string, upgrade = false) => ({
    id: ID,
    version,
    hash: `sha256:${version}`,
    path: `${ID}-${version}.fragment.json`,
    root,
    ...(upgrade ? { upgrade } : {}),
  });
  const index: CatalogIndex = {
    fragments: [ID],
    upgrades: { [ID]: ["0.2.0", "1.0.0"] },
    archives: [
      entry("0.1.0", `${ID}/`),
      entry("0.2.0", `${ID}@0.2.0/`, true),
      entry("1.0.0", `${ID}@1.0.0/`, true),
    ],
  };
  const roots = catalogRoots(base, async () => index);

  it("installs the highest catalog version inside a baseline entry's range", async () => {
    expect((await roots.installRootOf({ id: ID, range: "^0.1.0" })).href).toBe(
      `https://app.example/archives/${ID}/`,
    );
    expect((await roots.installRootOf({ id: ID, range: ">=0.1.0 <1.0.0" })).href).toBe(
      `https://app.example/archives/${ID}@0.2.0/`,
    );
    expect((await roots.installRootOf({ id: ID, range: "*" })).href).toBe(
      `https://app.example/archives/${ID}@1.0.0/`,
    );
  });

  it("installs the catalog's own archive for a plain id, not a version offered as an upgrade", async () => {
    expect((await roots.installRootOf(ID)).href).toBe(`https://app.example/archives/${ID}/`);
  });

  it("refuses a range the catalog does not meet", async () => {
    await expect(roots.installRootOf({ id: ID, range: "^2.0.0" })).rejects.toThrow(/range/);
  });

  it("looks for a plain id the catalog lists no archive of in its own folder", async () => {
    const bare = catalogRoots(base, async () => ({ fragments: ["org.example.old"] }));
    expect((await bare.installRootOf("org.example.old")).href).toBe(
      "https://app.example/archives/org.example.old/",
    );
  });

  it("loads each installed version's code from that version's folder", async () => {
    expect((await roots.rootOf(ID, "0.2.0")).href).toBe(
      `https://app.example/archives/${ID}@0.2.0/`,
    );
    expect((await roots.rootOf(ID, "0.1.0")).href).toBe(`https://app.example/archives/${ID}/`);
    expect((await roots.rootOf(ID)).href).toBe(`https://app.example/archives/${ID}/`);
  });
});
