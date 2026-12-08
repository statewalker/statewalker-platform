// The one-time migration of data stored under the fragments' old ids (statewalker/statewalker-root#625):
// profile keys and values, and the vault's secrets, before or at the first unlock.
import {
  createMemoryKeyStore,
  createMemoryStorage,
  createSystemProfile,
} from "@statewalker/system.profile";
import { describe, expect, it } from "vitest";
import {
  migrateFragmentIds,
  migrateProfile,
  PROFILE_DONE_KEY,
  renameIds,
  VAULT_DONE_KEY,
} from "../src/fragment-ids.js";

const device = () =>
  createSystemProfile({
    storage: createMemoryStorage(),
    prefix: "org.statewalker.apps.files:",
    vault: { keys: createMemoryKeyStore(), iterations: 1000 },
  });

describe("renameIds", () => {
  it("renames whole ids only", () => {
    expect(renameIds("org.statewalker.files/explorer")).toBe(
      "org.statewalker.fragment-files/explorer",
    );
    expect(renameIds('["org.statewalker.s3","org.statewalker.markdown"]')).toBe(
      '["org.statewalker.fragment-s3","org.statewalker.fragment-markdown"]',
    );
    expect(renameIds("org.statewalker.apps.files")).toBe("org.statewalker.apps.files");
    expect(renameIds("org.statewalker.files.extra")).toBe("org.statewalker.files.extra");
    expect(renameIds("org.statewalker.fragment-files")).toBe("org.statewalker.fragment-files");
    expect(renameIds("org.statewalker.s3x")).toBe("org.statewalker.s3x");
  });
});

describe("migrateProfile", () => {
  it("moves keys and rewrites values naming the old ids", () => {
    const { store } = device();
    store.set("settings/org.statewalker.files", {
      version: 1,
      values: { "editor.markdown": "markdown" },
    });
    store.set("fragments/org.statewalker.s3", { id: "org.statewalker.s3", enabled: false });
    store.set("workbench/layouts/desktop", {
      panels: [{ view: "org.statewalker.text-editor/editor", instance: "file:///browser/a.md" }],
      zones: { left: ["org.statewalker.files/explorer"] },
    });
    store.set("l10n/locale", "fr");
    expect(migrateProfile(store).sort()).toEqual([
      "fragments/org.statewalker.s3",
      "settings/org.statewalker.files",
      "workbench/layouts/desktop",
    ]);
    expect(store.keys().sort()).toEqual([
      "fragments/org.statewalker.fragment-s3",
      "l10n/locale",
      "settings/org.statewalker.fragment-files",
      "workbench/layouts/desktop",
    ]);
    expect(store.get("fragments/org.statewalker.fragment-s3")).toEqual({
      id: "org.statewalker.fragment-s3",
      enabled: false,
    });
    expect(store.get("workbench/layouts/desktop")).toEqual({
      panels: [
        { view: "org.statewalker.fragment-text-editor/editor", instance: "file:///browser/a.md" },
      ],
      zones: { left: ["org.statewalker.fragment-files/explorer"] },
    });
    expect(migrateProfile(store)).toEqual([]);
  });

  it("keeps a value already stored under the new key", () => {
    const { store } = device();
    store.set("settings/org.statewalker.files", { values: { showHidden: true } });
    store.set("settings/org.statewalker.fragment-files", { values: { showHidden: false } });
    migrateProfile(store);
    expect(store.keys()).toEqual(["settings/org.statewalker.fragment-files"]);
    expect(store.get("settings/org.statewalker.fragment-files")).toEqual({
      values: { showHidden: false },
    });
  });
});

describe("migrateFragmentIds", () => {
  const noOpfs = async () => undefined;

  it("moves the secrets of an unlocked vault, once", async () => {
    const { store, vault } = device();
    await vault.load();
    await vault.create("correct horse", { remember: false });
    await vault.secrets("org.statewalker.s3").put("S3_CONNECTION_MAIN", "key-1");
    await vault.secrets("system.ai").put("API_KEY", "other");
    await migrateFragmentIds({ profile: store, vault }, noOpfs);
    expect(await vault.secrets("org.statewalker.s3").names()).toEqual([]);
    expect(await vault.secrets("org.statewalker.fragment-s3").get("S3_CONNECTION_MAIN")).toBe(
      "key-1",
    );
    expect(await vault.secrets("system.ai").get("API_KEY")).toBe("other");
    expect(store.get(PROFILE_DONE_KEY)).toBe(true);
    expect(store.get(VAULT_DONE_KEY)).toBe(true);
  });

  it("moves the secrets of a locked vault at its first unlock", async () => {
    const { store, vault } = device();
    await vault.load();
    await vault.create("correct horse", { remember: false });
    await vault.secrets("org.statewalker.s3").put("S3_CONNECTION_MAIN", "key-1");
    vault.lock();
    await migrateFragmentIds({ profile: store, vault }, noOpfs);
    expect(store.get(VAULT_DONE_KEY)).toBeUndefined();
    await vault.unlock("correct horse");
    await expect.poll(() => store.get(VAULT_DONE_KEY)).toBe(true);
    expect(await vault.secrets("org.statewalker.fragment-s3").get("S3_CONNECTION_MAIN")).toBe(
      "key-1",
    );
    expect(await vault.secrets("org.statewalker.s3").names()).toEqual([]);
  });

  it("starts on when the OPFS move fails, and tries again at the next start", async () => {
    const { store, vault } = device();
    await vault.load();
    // The old folder is there, and the copy fails partway (a full quota).
    const failing = async () =>
      ({
        getDirectoryHandle: async () => ({
          // biome-ignore lint/correctness/useYield: fails before its first entry
          async *entries() {
            throw new DOMException("quota", "QuotaExceededError");
          },
        }),
      }) as unknown as FileSystemDirectoryHandle;
    await expect(migrateFragmentIds({ profile: store, vault }, failing)).resolves.toBeUndefined();
    expect(store.get(PROFILE_DONE_KEY)).toBeUndefined();
    await migrateFragmentIds({ profile: store, vault }, noOpfs);
    expect(store.get(PROFILE_DONE_KEY)).toBe(true);
  });

  it("marks the vault done when there is none", async () => {
    const { store, vault } = device();
    await vault.load();
    await migrateFragmentIds({ profile: store, vault }, noOpfs);
    expect(store.get(VAULT_DONE_KEY)).toBe(true);
  });
});
