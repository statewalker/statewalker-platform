import { describe, expect, it } from "vitest";
import {
  type CatalogFragment,
  catalogFragmentOf,
  createAppRuntime,
  createMemoryRuntimeStorage,
  type FeatureManifest,
  loadRuntimeConfiguration,
  RUNTIME_CONFIGURATION_FORMAT_VERSION,
  type RuntimeCatalog,
  RuntimeConfigurationError,
  RuntimeResolutionError,
  readFeatureManifest,
  saveRuntimeConfiguration,
  validateRuntimeConfiguration,
} from "../src/index.js";
import { archive, fragment } from "./helpers.js";

const FEATURE_SCHEMA = "https://example.org/schemas/feature.v1.schema.json";

const APP = "org.example.app-notes";
const FEATURE_FILES = "org.example.feature-files";
const FEATURE_TODOS = "org.example.feature-todos";
const FILES = "org.example.fragment-files";
const MARKDOWN = "org.example.fragment-markdown";
const OUTLINE = "org.example.fragment-outline";
const TODOS = "org.example.fragment-todos";
const MIME = "org.example.fragment-mime";

/** A `feature.jsonc`'s text read back, as a host's catalog holds it. */
function feature(manifest: Record<string, unknown>): FeatureManifest {
  return readFeatureManifest(
    `// a feature\n${JSON.stringify({ $schema: FEATURE_SCHEMA, version: "1.0.0", ...manifest })}`,
  );
}

/** A catalog fragment from an archive's files. */
function catalogFragment(
  id: string,
  extra: Record<string, unknown> = {},
  options: Partial<Pick<CatalogFragment, "activation">> = {},
): CatalogFragment {
  return { ...catalogFragmentOf(archive(fragment(id, extra))), ...options };
}

/**
 * The notes application: it includes the files feature (files at ^0.4, mime optional) and
 * markdown, which requires mime; outline is included and optional too. Todos is a feature
 * offered beside it.
 */
function notesCatalog(): RuntimeCatalog {
  return {
    features: [
      feature({
        id: APP,
        version: "1.2.0",
        brand: { name: "Notes" },
        layout: { centre: ["notes"] },
        includes: [
          { feature: FEATURE_FILES, range: "^1.0.0" },
          { fragment: MARKDOWN, range: "^2.0.0" },
          { fragment: OUTLINE, optional: true },
        ],
        settings: { [`${MARKDOWN}/lineWrap`]: true, [`${FILES}/sort`]: "name" },
      }),
      feature({ id: APP, version: "1.1.0", brand: { name: "Notes" } }),
      feature({
        id: FEATURE_FILES,
        version: "1.3.0",
        includes: [{ fragment: FILES, range: "^0.4.0" }],
        settings: { [`${FILES}/sort`]: "date", [`${FILES}/hidden`]: false },
      }),
      feature({
        id: FEATURE_TODOS,
        version: "0.3.1",
        includes: [{ fragment: TODOS, range: "^0.3.0" }],
      }),
    ],
    fragments: [
      catalogFragment(FILES, { version: "0.4.2", aspects: { server: {} } }),
      catalogFragment(FILES, { version: "0.4.0", aspects: { server: {} } }),
      catalogFragment(FILES, { version: "0.5.0", aspects: { server: {} } }),
      catalogFragment(
        MARKDOWN,
        {
          version: "2.1.0",
          requires: { [MIME]: "^1.0.0" },
          aspects: {
            client: {
              extensions: [{ point: "org.example.fragment-files/viewers", data: { mime: "md" } }],
            },
          },
        },
        { activation: "eager" },
      ),
      catalogFragment(MIME, { version: "1.4.0" }),
      catalogFragment(TODOS, { version: "0.3.5", aspects: { server: {} } }),
    ],
  };
}

describe("creating an app runtime from an application", () => {
  it("stores the application reference, the overlay and the resolved fragments", async () => {
    const storage = createMemoryRuntimeStorage();
    const created = await createAppRuntime(storage, {
      id: "john-smith/notes",
      application: { id: APP },
      catalog: notesCatalog(),
    });

    expect(created).toEqual({
      $schema: "https://statewalker.dev/schemas/runtime-configuration/1.json",
      formatVersion: RUNTIME_CONFIGURATION_FORMAT_VERSION,
      id: "john-smith/notes",
      application: { id: APP, version: "1.2.0" },
      overlay: {},
      resolved: {
        features: [
          { id: APP, version: "1.2.0", via: [], requiredBy: [] },
          { id: FEATURE_FILES, version: "1.3.0", via: [APP], requiredBy: [] },
        ],
        fragments: [
          {
            id: FILES,
            version: "0.4.2",
            placement: "instance",
            activation: "lazy",
            via: [FEATURE_FILES],
            requiredBy: [],
            snapshot: { commands: [], adapters: [], extensions: [] },
          },
          {
            id: MARKDOWN,
            version: "2.1.0",
            placement: "process",
            activation: "eager",
            via: [APP],
            requiredBy: [],
            snapshot: {
              commands: [],
              adapters: [],
              extensions: [
                {
                  aspect: "client",
                  point: "org.example.fragment-files/viewers",
                  data: { mime: "md" },
                },
              ],
            },
          },
          {
            id: MIME,
            version: "1.4.0",
            placement: "process",
            activation: "lazy",
            via: [],
            requiredBy: [MARKDOWN],
            snapshot: { commands: [], adapters: [], extensions: [] },
          },
        ],
        // The application's defaults beat the features' it includes.
        settings: {
          [`${MARKDOWN}/lineWrap`]: true,
          [`${FILES}/sort`]: "name",
          [`${FILES}/hidden`]: false,
        },
      },
    });
    expect(await loadRuntimeConfiguration(storage)).toEqual(created);
  });

  it("takes the application at the version asked for", async () => {
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/old-notes",
      application: { id: APP, range: "~1.1.0" },
      catalog: notesCatalog(),
    });
    expect(created.application).toEqual({ id: APP, version: "1.1.0" });
    expect(created.resolved.fragments).toEqual([]);
  });

  it("applies the overlay: features and fragments added or excluded", async () => {
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      overlay: {
        features: { add: [{ id: FEATURE_TODOS, range: "^0.3" }], exclude: [FEATURE_FILES] },
        fragments: { add: [{ id: FILES, range: "^0.5.0" }], exclude: [] },
      },
      catalog: notesCatalog(),
    });
    expect(created.resolved.features.map((f) => [f.id, f.version, f.via])).toEqual([
      [APP, "1.2.0", []],
      [FEATURE_TODOS, "0.3.1", []],
    ]);
    expect(created.resolved.fragments.map((f) => [f.id, f.version, f.via, f.requiredBy])).toEqual([
      // Added by the user alone: no feature brought it in, nothing requires it.
      [FILES, "0.5.0", [], []],
      [MARKDOWN, "2.1.0", [APP], []],
      [MIME, "1.4.0", [], [MARKDOWN]],
      [TODOS, "0.3.5", [FEATURE_TODOS], []],
    ]);
    // The excluded feature's defaults are gone with it.
    expect(created.resolved.settings).toEqual({
      [`${MARKDOWN}/lineWrap`]: true,
      [`${FILES}/sort`]: "name",
    });
  });

  it("keeps the overlay the user gave, as given", async () => {
    const overlay = {
      fragments: { add: [], exclude: [OUTLINE] },
      mounts: [{ name: "work", type: "s3", config: { bucket: "acme" }, secret: "vault:s3/acme" }],
      projects: [{ name: "work", root: "mount://work/" }],
      settings: { [`${MARKDOWN}/lineWrap`]: false },
      l10n: { locale: "fr", fallback: "en" },
      access: { members: [], rules: [] },
      consent: {},
    };
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      overlay,
      catalog: notesCatalog(),
    });
    expect(created.overlay).toEqual(overlay);
  });
});

describe("a blank app runtime", () => {
  it("has no application, an empty overlay and nothing resolved", async () => {
    const storage = createMemoryRuntimeStorage();
    const created = await createAppRuntime(storage, {
      id: "john-smith/scratch",
      catalog: notesCatalog(),
    });
    expect(created).toEqual({
      $schema: "https://statewalker.dev/schemas/runtime-configuration/1.json",
      formatVersion: 1,
      id: "john-smith/scratch",
      overlay: {},
      resolved: { features: [], fragments: [], settings: {} },
    });
    expect("application" in created).toBe(false);
    expect(await loadRuntimeConfiguration(storage)).toEqual(created);
  });

  it("is assembled from features and fragments the user adds", async () => {
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/scratch",
      overlay: { fragments: { add: [{ id: MARKDOWN, range: "^2" }], exclude: [] } },
      catalog: notesCatalog(),
    });
    expect(created.resolved.fragments.map((f) => [f.id, f.via, f.requiredBy])).toEqual([
      [MARKDOWN, [], []],
      [MIME, [], [MARKDOWN]],
    ]);
  });
});

describe("resolution failures", () => {
  it("fails on a range conflict, naming both include paths", async () => {
    const catalog = notesCatalog();
    const error = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      // The files feature asks for ^0.4.0, the user for ^0.5.0.
      overlay: { fragments: { add: [{ id: FILES, range: "^0.5.0" }], exclude: [] } },
      catalog,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RuntimeResolutionError);
    const { code, id, paths, message } = error as RuntimeResolutionError;
    expect(code).toBe("conflict");
    expect(id).toBe(FILES);
    expect(paths).toEqual([
      [APP, FEATURE_FILES, FILES],
      ["overlay", FILES],
    ]);
    expect(message).toContain(`${APP} > ${FEATURE_FILES} > ${FILES}`);
    expect(message).toContain(`overlay > ${FILES}`);
  });

  it("fails on a conflict between a fragment's requirement and an include", async () => {
    const catalog = notesCatalog();
    const error = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      overlay: { fragments: { add: [{ id: MIME, range: "^2.0.0" }], exclude: [] } },
      catalog: {
        ...catalog,
        fragments: [...catalog.fragments, catalogFragment(MIME, { version: "2.0.0" })],
      },
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RuntimeResolutionError);
    expect((error as RuntimeResolutionError).paths).toEqual([
      [APP, MARKDOWN, MIME],
      ["overlay", MIME],
    ]);
  });

  it("skips a missing optional include", async () => {
    // outline is optional in the application and not in the catalog.
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      catalog: notesCatalog(),
    });
    expect(created.resolved.fragments.map((f) => f.id)).not.toContain(OUTLINE);
  });

  it("takes an optional include when the catalog has it", async () => {
    const catalog = notesCatalog();
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      catalog: { ...catalog, fragments: [...catalog.fragments, catalogFragment(OUTLINE)] },
    });
    expect(created.resolved.fragments.find((f) => f.id === OUTLINE)?.via).toEqual([APP]);
  });

  it("leaves out what a skipped optional item would have brought in", async () => {
    const OPT = "org.example.feature-opt";
    const F1 = "org.example.feature-one";
    const F2 = "org.example.feature-two";
    const X = "org.example.fragment-x";
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      catalog: {
        features: [
          feature({ id: APP, brand: {}, includes: [{ feature: F1 }, { feature: F2 }] }),
          // Both include opt, optionally, at ranges no version satisfies together.
          feature({ id: F1, includes: [{ feature: OPT, range: "^1.0.0", optional: true }] }),
          feature({ id: F2, includes: [{ feature: OPT, range: "^2.0.0", optional: true }] }),
          feature({ id: OPT, version: "1.0.0", includes: [{ fragment: X }] }),
          feature({ id: OPT, version: "2.0.0", includes: [{ fragment: X }] }),
        ],
        fragments: [catalogFragment(X)],
      },
    });
    expect(created.resolved.features.map((f) => f.id)).toEqual([APP, F1, F2]);
    expect(created.resolved.fragments).toEqual([]);
  });

  it("fails on a missing required include, naming its path", async () => {
    const catalog = notesCatalog();
    const error = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      catalog: { ...catalog, fragments: catalog.fragments.filter((f) => f.manifest.id !== FILES) },
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RuntimeResolutionError);
    expect((error as RuntimeResolutionError).code).toBe("missing");
    expect((error as RuntimeResolutionError).paths).toEqual([[APP, FEATURE_FILES, FILES]]);
  });

  it("fails on a missing requirement, naming the fragment requiring it", async () => {
    const catalog = notesCatalog();
    const error = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      catalog: { ...catalog, fragments: catalog.fragments.filter((f) => f.manifest.id !== MIME) },
    }).catch((e: unknown) => e);
    expect((error as RuntimeResolutionError).code).toBe("missing");
    expect((error as RuntimeResolutionError).paths).toEqual([[APP, MARKDOWN, MIME]]);
  });

  it("fails when an excluded fragment is required, naming the path requiring it", async () => {
    const error = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      overlay: { fragments: { add: [], exclude: [MIME] } },
      catalog: notesCatalog(),
    }).catch((e: unknown) => e);
    expect((error as RuntimeResolutionError).code).toBe("excluded");
    expect((error as RuntimeResolutionError).paths).toEqual([
      [APP, MARKDOWN, MIME],
      ["overlay", "exclude", MIME],
    ]);
  });

  it("fails for an application the catalog does not hold", async () => {
    const error = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: "org.example.app-unknown" },
      catalog: notesCatalog(),
    }).catch((e: unknown) => e);
    expect((error as RuntimeResolutionError).code).toBe("missing");
    expect((error as RuntimeResolutionError).paths).toEqual([["org.example.app-unknown"]]);
  });

  it("refuses to create an app runtime twice in one storage", async () => {
    const storage = createMemoryRuntimeStorage();
    const created = await createAppRuntime(storage, {
      id: "john-smith/notes",
      catalog: notesCatalog(),
    });
    await expect(
      createAppRuntime(storage, {
        id: "john-smith/notes",
        application: { id: APP },
        catalog: notesCatalog(),
      }),
    ).rejects.toThrow(/already exists/);
    expect(await loadRuntimeConfiguration(storage)).toEqual(created);
  });

  it("stores nothing when creation fails", async () => {
    const storage = createMemoryRuntimeStorage();
    await createAppRuntime(storage, {
      id: "john-smith/notes",
      application: { id: "org.example.app-unknown" },
      catalog: notesCatalog(),
    }).catch(() => undefined);
    expect(await loadRuntimeConfiguration(storage)).toBeUndefined();
  });
});

describe("secrets", () => {
  it("accepts secrets given as vault: references", async () => {
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      overlay: {
        mounts: [{ name: "work", type: "s3", config: { bucket: "a" }, secret: "vault:s3/acme" }],
        consent: { proxy: { secrets: ["vault:proxy/user", "vault:proxy/password"] } },
      },
      catalog: notesCatalog(),
    });
    expect(created.overlay.mounts?.[0]?.secret).toBe("vault:s3/acme");
  });

  it("keeps ordinary values whose keys merely mention a token or a key", async () => {
    const overlay = {
      settings: { "org.example.fragment-chat/maxTokens": 4096, [`${TODOS}/tokenizer`]: "bpe" },
      mounts: [{ name: "w", type: "s3", config: { accessKeyId: "AKIA-public-id" } }],
    };
    const storage = createMemoryRuntimeStorage();
    const created = await createAppRuntime(storage, {
      id: "john-smith/chat",
      overlay,
      catalog: notesCatalog(),
    });
    expect(created.overlay).toEqual(overlay);
    expect((await loadRuntimeConfiguration(storage))?.overlay).toEqual(overlay);
  });

  it.each([
    ["a mount's secret", { mounts: [{ name: "w", type: "s3", secret: "AKIA-plain" }] }],
    ["a secret nested deeper", { consent: { proxy: { secret: "hunter2" } } }],
    ["one of a list of secrets", { access: { rules: [{ secrets: ["vault:a", "plain"] }] } }],
    ["an empty vault: reference", { mounts: [{ name: "w", type: "s3", secret: "vault:" }] }],
  ])("refuses %s that is not a vault: reference", async (_, overlay) => {
    const storage = createMemoryRuntimeStorage();
    const error = await createAppRuntime(storage, {
      id: "john-smith/notes",
      overlay,
      catalog: notesCatalog(),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RuntimeConfigurationError);
    expect((error as RuntimeConfigurationError).message).toContain("vault:");
    expect(await loadRuntimeConfiguration(storage)).toBeUndefined();
  });
});

describe("the stored document", () => {
  it("is valid against its schema", async () => {
    const created = await createAppRuntime(createMemoryRuntimeStorage(), {
      id: "john-smith/notes",
      application: { id: APP },
      catalog: notesCatalog(),
    });
    expect(validateRuntimeConfiguration(created)).toEqual({ valid: true, problems: [] });
  });

  it("is refused by the schema when malformed", () => {
    const result = validateRuntimeConfiguration({
      formatVersion: 1,
      id: "not an id",
      overlay: { mounts: [{ type: "s3" }] },
      resolved: { features: [], fragments: [{ id: FILES }], settings: {} },
    });
    expect(result.valid).toBe(false);
    expect(result.problems.length).toBeGreaterThan(0);
  });

  it("keeps unknown fields through a load and a save", async () => {
    const storage = createMemoryRuntimeStorage();
    const created = await createAppRuntime(storage, {
      id: "john-smith/notes",
      application: { id: APP },
      catalog: notesCatalog(),
    });
    const later = {
      ...created,
      futureField: { kept: true },
      overlay: { ...created.overlay, futureOverlayField: [1, 2] },
      resolved: {
        ...created.resolved,
        fragments: created.resolved.fragments.map((f) => ({ ...f, futureEntryField: "x" })),
      },
    };
    await saveRuntimeConfiguration(storage, later);
    const loaded = await loadRuntimeConfiguration(storage);
    expect(loaded).toEqual(later);
    await saveRuntimeConfiguration(storage, loaded as typeof later);
    expect(await loadRuntimeConfiguration(storage)).toEqual(later);
  });

  it("refuses a document of a newer format than this host reads", async () => {
    const storage = createMemoryRuntimeStorage();
    await storage.put("runtime-configuration", {
      formatVersion: RUNTIME_CONFIGURATION_FORMAT_VERSION + 1,
      id: "john-smith/notes",
      overlay: {},
      resolved: { features: [], fragments: [], settings: {} },
    });
    await expect(loadRuntimeConfiguration(storage)).rejects.toThrow(RuntimeConfigurationError);
  });

  it("refuses to save a document holding a plain secret", async () => {
    const storage = createMemoryRuntimeStorage();
    const created = await createAppRuntime(storage, {
      id: "john-smith/notes",
      catalog: notesCatalog(),
    });
    await expect(
      saveRuntimeConfiguration(storage, {
        ...created,
        overlay: { mounts: [{ name: "w", type: "s3", secret: "plain" }] },
      }),
    ).rejects.toThrow(RuntimeConfigurationError);
    expect(await loadRuntimeConfiguration(storage)).toEqual(created);
  });
});

describe("feature.jsonc", () => {
  it("is refused when it does not match its schema", () => {
    expect(() =>
      readFeatureManifest(
        JSON.stringify({ $schema: FEATURE_SCHEMA, id: FEATURE_FILES, version: "1.0.0", extra: 1 }),
      ),
    ).toThrow(/feature\.jsonc/);
  });

  it("is refused with a range that is not a semver range", () => {
    expect(() =>
      feature({ id: FEATURE_FILES, includes: [{ fragment: FILES, range: "not a range" }] }),
    ).toThrow(/range/);
  });

  it("is refused with a version that is not semver", () => {
    expect(() => feature({ id: FEATURE_FILES, version: "one" })).toThrow(/version/);
  });

  it("is refused with a setting key that names no fragment", () => {
    expect(() => feature({ id: FEATURE_FILES, settings: { lineWrap: true } })).toThrow(/settings/);
  });
});
