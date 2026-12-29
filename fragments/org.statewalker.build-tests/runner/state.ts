// The state Vitest's modules look for as they load, which its own workers set before them: this
// module is imported first.

const state = {
  ctx: { pool: "threads" },
  environment: { name: "worker" },
  durations: {},
  providedContext: {},
  filepath: "",
  onCleanup() {},
  rpc: new Proxy({}, { get: () => async () => undefined }),
  config: {
    root: "/",
    name: "",
    pool: "threads",
    sequence: { hooks: "stack", setupFiles: "list", concurrent: false, seed: 1 },
    maxConcurrency: 5,
    testTimeout: 5_000,
    hookTimeout: 10_000,
    setupFiles: [],
    retry: 0,
    passWithNoTests: false,
    expect: {},
    tags: [],
    strictTags: false,
    experimental: { importDurations: { limit: 0 } },
    // no file is written from here: a snapshot kept in one is not found, and fails
    snapshotOptions: {
      updateSnapshot: "none",
      expand: false,
      snapshotFormat: {},
      snapshotEnvironment: {
        getVersion: () => "1",
        getHeader: () => "",
        resolvePath: async (path: string) => `${path}.snap`,
        resolveRawPath: async (_: string, path: string) => path,
        readSnapshotFile: async () => null,
        saveSnapshotFile: async () => {},
        removeSnapshotFile: async () => {},
      },
    },
  },
};

(globalThis as Record<string, unknown>).__vitest_worker__ = state;

export default state;
