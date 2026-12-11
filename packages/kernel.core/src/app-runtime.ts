import { type RuntimeCatalog, resolveRuntime } from "./resolver.js";
import {
  checkOverlaySecrets,
  RUNTIME_CONFIGURATION_FORMAT_VERSION,
  RUNTIME_CONFIGURATION_KEY,
  RUNTIME_CONFIGURATION_SCHEMA_URL,
  type RuntimeConfiguration,
  RuntimeConfigurationError,
  type RuntimeOverlay,
  type RuntimeStorage,
  saveRuntimeConfiguration,
} from "./runtime-configuration.js";

/** How to create an app runtime. */
export interface CreateAppRuntimeOptions {
  /** Its id, `<user>/<name>`; it never changes. */
  readonly id: string;
  /**
   * The application to create it from: its id and, optionally, the range of versions to take
   * (the highest the catalog holds by default). Absent: a blank app runtime.
   */
  readonly application?: { readonly id: string; readonly range?: string };
  /** The user's changes from the start; an empty overlay by default. */
  readonly overlay?: RuntimeOverlay;
  /** The host's catalog of features and fragments. */
  readonly catalog: RuntimeCatalog;
}

/**
 * Create an app runtime's runtime configuration in its storage: the application reference at the
 * exact version taken, the overlay as given, and the resolved section the application and the
 * overlay flatten to against the catalog. Returns the document stored. Refused, nothing stored,
 * when the storage already holds one (`RuntimeConfigurationError`), when the overlay holds a
 * secret that is not a `vault:` reference (`RuntimeConfigurationError`), or when the resolution
 * fails (`RuntimeResolutionError`).
 */
export async function createAppRuntime(
  storage: RuntimeStorage,
  options: CreateAppRuntimeOptions,
): Promise<RuntimeConfiguration> {
  if ((await storage.get(RUNTIME_CONFIGURATION_KEY)) !== undefined) {
    throw new RuntimeConfigurationError([`the app runtime "${options.id}" already exists`]);
  }
  const overlay = structuredClone(options.overlay ?? {}) as RuntimeOverlay;
  const secrets = checkOverlaySecrets(overlay);
  if (secrets.length > 0) throw new RuntimeConfigurationError(secrets);
  const { application, features, fragments, settings } = resolveRuntime(options.catalog, {
    application: options.application,
    overlay,
  });
  const document: RuntimeConfiguration = {
    $schema: RUNTIME_CONFIGURATION_SCHEMA_URL,
    formatVersion: RUNTIME_CONFIGURATION_FORMAT_VERSION,
    id: options.id,
    ...(application ? { application } : {}),
    overlay,
    resolved: { features, fragments, settings },
  };
  await saveRuntimeConfiguration(storage, document);
  return document;
}
