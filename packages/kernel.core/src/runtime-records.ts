import {
  appliedMigrationsKey,
  type FragmentRecord,
  fragmentRecordKey,
  type KernelRecords,
  type MigrationState,
} from "./records.js";
import {
  loadRuntimeConfiguration,
  type ResolvedSection,
  type RuntimeStorage,
  saveRuntimeConfiguration,
} from "./runtime-configuration.js";

const FRAGMENTS = fragmentRecordKey("");
const MIGRATIONS = appliedMigrationsKey("");

/** Which map of the resolved section a kernel key lands in, and under which id. */
function locate(key: string): { field: "installed" | "migrations"; id: string } {
  if (key.startsWith(FRAGMENTS)) return { field: "installed", id: key.slice(FRAGMENTS.length) };
  if (key.startsWith(MIGRATIONS)) return { field: "migrations", id: key.slice(MIGRATIONS.length) };
  throw new Error(`The kernel keeps no record under "${key}"`);
}

/**
 * The kernel's records of an app runtime's installed set, kept in its runtime configuration's
 * `resolved` section: each fragment's record under `resolved.installed[<id>]`, the migrations of
 * its data under `resolved.migrations[<id>]`. Every write loads, changes and saves the document,
 * one write at a time, so the stored runtime configuration is always the authority. Writes are refused while the app
 * runtime has no runtime configuration (`createAppRuntime` first).
 */
export function createRuntimeRecords(storage: RuntimeStorage): KernelRecords & {
  keys(): Promise<string[]>;
} {
  async function load() {
    const document = await loadRuntimeConfiguration(storage);
    if (!document) throw new Error("The app runtime has no runtime configuration yet");
    return document;
  }
  /** The last write: writes run one after the other, so none is lost between a load and a save. */
  let writes: Promise<void> = Promise.resolve();
  function change(
    key: string,
    update: (map: Record<string, unknown>, id: string) => void,
  ): Promise<void> {
    const next = writes.then(() => write(key, update));
    writes = next.catch(() => undefined);
    return next;
  }
  async function write(
    key: string,
    update: (map: Record<string, unknown>, id: string) => void,
  ): Promise<void> {
    const document = await load();
    const { field, id } = locate(key);
    const map = { ...(document.resolved[field] ?? {}) } as Record<string, unknown>;
    update(map, id);
    const resolved: ResolvedSection = { ...document.resolved, [field]: map };
    await saveRuntimeConfiguration(storage, { ...document, resolved });
  }
  return {
    async get(key) {
      const document = await loadRuntimeConfiguration(storage);
      const { field, id } = locate(key);
      const value = document?.resolved[field]?.[id];
      return value === undefined ? undefined : structuredClone(value);
    },
    async set(key, value) {
      await change(key, (map, id) => {
        map[id] = structuredClone(value) as FragmentRecord | MigrationState;
      });
    },
    async delete(key) {
      await change(key, (map, id) => {
        delete map[id];
      });
    },
    async keys() {
      const document = await loadRuntimeConfiguration(storage);
      return [
        ...Object.keys(document?.resolved.installed ?? {}).map(fragmentRecordKey),
        ...Object.keys(document?.resolved.migrations ?? {}).map(appliedMigrationsKey),
      ];
    },
  };
}
