import { Validator } from "@cfworker/json-schema";
import type { FragmentRecord, MigrationState } from "./records.js";
import { describeErrors } from "./validation.js";

/** The format this kernel writes and reads; an older document is migrated forward on load. */
export const RUNTIME_CONFIGURATION_FORMAT_VERSION = 1;

/** The `$schema` a runtime configuration names. */
export const RUNTIME_CONFIGURATION_SCHEMA_URL =
  "https://statewalker.dev/schemas/runtime-configuration/1.json";

/** The storage key an app runtime keeps its runtime configuration under. */
export const RUNTIME_CONFIGURATION_KEY = "runtime-configuration";

/** The prefix of a secret's reference: the vault key it names (`vault:s3/acme`). */
export const VAULT_PREFIX = "vault:";

/** An app runtime's id: `<user>/<name>`, lowercase letters, digits and inner `.`, `_`, `-`. */
const RUNTIME_ID_PATTERN = "^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$";

const ID_PATTERN = "^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z](?:[a-z0-9-]*[a-z0-9])?)+$";

/**
 * The JSON Schema (2020-12) of a runtime configuration, format 1: the stored form of an app
 * runtime. Unknown fields are allowed everywhere, so a document written by a later host keeps
 * them through a load and a save here. The package ships the same document as
 * `schemas/runtime-configuration.v1.schema.json`.
 */
export const runtimeConfigurationSchemaV1 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Runtime configuration of an app runtime, format 1",
  type: "object",
  required: ["formatVersion", "id", "overlay", "resolved"],
  properties: {
    $schema: { type: "string" },
    formatVersion: { type: "integer", minimum: 1 },
    id: {
      description: "The app runtime's id, <user>/<name>; it never changes.",
      type: "string",
      pattern: RUNTIME_ID_PATTERN,
    },
    application: {
      description: "The application it was created from (a reference, never a copy).",
      type: "object",
      required: ["id", "version"],
      properties: {
        id: { type: "string", pattern: ID_PATTERN },
        version: { type: "string", minLength: 1 },
      },
    },
    overlay: { $ref: "#/$defs/overlay" },
    resolved: { $ref: "#/$defs/resolved" },
  },
  $defs: {
    reference: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", pattern: ID_PATTERN },
        range: { type: "string", minLength: 1 },
      },
    },
    addOrExclude: {
      type: "object",
      properties: {
        add: { type: "array", items: { $ref: "#/$defs/reference" } },
        exclude: { type: "array", items: { type: "string", pattern: ID_PATTERN } },
      },
    },
    vaultReference: {
      description: "A secret, only ever as a reference to a vault key.",
      type: "string",
      pattern: "^vault:.+",
    },
    overlay: {
      description: "The user's changes, kept apart from the application.",
      type: "object",
      properties: {
        features: { $ref: "#/$defs/addOrExclude" },
        fragments: { $ref: "#/$defs/addOrExclude" },
        mounts: {
          type: "array",
          items: {
            type: "object",
            required: ["name", "type"],
            properties: {
              name: { type: "string", minLength: 1 },
              type: { type: "string", minLength: 1 },
              config: { type: "object" },
              secret: { $ref: "#/$defs/vaultReference" },
            },
          },
        },
        projects: {
          description: "Project roots only; a project's details stay in its .project/.",
          type: "array",
          items: {
            type: "object",
            required: ["name", "root"],
            properties: {
              name: { type: "string", minLength: 1 },
              root: { type: "string", minLength: 1 },
            },
          },
        },
        settings: { description: "App-runtime settings, <fragment-id>/<key>.", type: "object" },
        l10n: {
          type: "object",
          properties: { locale: { type: "string" }, fallback: { type: "string" } },
        },
        access: {
          description: "The access list and path rules.",
          type: "object",
          properties: { members: { type: "array" }, rules: { type: "array" } },
        },
        consent: { description: "Fragment consent (Allow, Ask, Block).", type: "object" },
      },
    },
    snapshot: {
      description: "The fragment's contributions, registered as stand-ins on wake.",
      type: "object",
      required: ["commands", "adapters", "extensions"],
      properties: {
        commands: { type: "array" },
        adapters: { type: "array" },
        extensions: { type: "array" },
      },
    },
    resolvedFragment: {
      type: "object",
      required: ["id", "version", "placement", "activation", "via", "requiredBy", "snapshot"],
      properties: {
        id: { type: "string", pattern: ID_PATTERN },
        version: { type: "string", minLength: 1 },
        placement: { enum: ["instance", "process"] },
        activation: { enum: ["lazy", "eager"] },
        via: { type: "array", items: { type: "string" } },
        requiredBy: { type: "array", items: { type: "string" } },
        snapshot: { $ref: "#/$defs/snapshot" },
      },
    },
    resolvedFeature: {
      type: "object",
      required: ["id", "version", "via", "requiredBy"],
      properties: {
        id: { type: "string", pattern: ID_PATTERN },
        version: { type: "string", minLength: 1 },
        via: { type: "array", items: { type: "string" } },
        requiredBy: { type: "array", items: { type: "string" } },
      },
    },
    resolved: {
      description: "Written by the host: what the application and the overlay resolve to.",
      type: "object",
      required: ["features", "fragments", "settings"],
      properties: {
        features: { type: "array", items: { $ref: "#/$defs/resolvedFeature" } },
        fragments: { type: "array", items: { $ref: "#/$defs/resolvedFragment" } },
        settings: { description: "The features' setting defaults.", type: "object" },
        installed: {
          description: "The kernel's record of each installed fragment.",
          type: "object",
          additionalProperties: {
            type: "object",
            required: ["version", "archive", "enabled"],
            properties: {
              version: { type: "string" },
              archive: { type: "string" },
              enabled: { type: "boolean" },
            },
          },
        },
        migrations: {
          description: "The migrations applied to each fragment's data.",
          type: "object",
          additionalProperties: {
            type: "object",
            required: ["applied"],
            properties: { applied: { type: "array", items: { type: "string" } } },
          },
        },
      },
    },
  },
} as const;

/** A feature or a fragment the overlay adds, at a range (any version when absent). */
export interface OverlayReference {
  readonly id: string;
  readonly range?: string;
}

/** Features or fragments the overlay adds or excludes. */
export interface OverlayAddOrExclude {
  readonly add?: readonly OverlayReference[];
  readonly exclude?: readonly string[];
}

/** A mount of the app runtime; its secret only as a `vault:` reference. */
export interface OverlayMount {
  readonly name: string;
  readonly type: string;
  readonly config?: Readonly<Record<string, unknown>>;
  readonly secret?: string;
  readonly [field: string]: unknown;
}

/** The user's changes to the application, kept apart from it. */
export interface RuntimeOverlay {
  readonly features?: OverlayAddOrExclude;
  readonly fragments?: OverlayAddOrExclude;
  readonly mounts?: readonly OverlayMount[];
  readonly projects?: readonly { readonly name: string; readonly root: string }[];
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly l10n?: { readonly locale?: string; readonly fallback?: string };
  readonly access?: { readonly members?: readonly unknown[]; readonly rules?: readonly unknown[] };
  readonly consent?: Readonly<Record<string, unknown>>;
  readonly [field: string]: unknown;
}

/** A fragment's contributions, as its manifests declare them. */
export interface ContributionSnapshot {
  readonly commands: readonly unknown[];
  readonly adapters: readonly unknown[];
  readonly extensions: readonly unknown[];
}

/** Where a fragment runs: in its own fragment instance, or in the app runtime's process only. */
export type FragmentPlacement = "instance" | "process";

/** When a fragment's module is loaded: on first use, or at wake. */
export type FragmentActivation = "lazy" | "eager";

/**
 * One fragment of the resolved set. `via` names the features that include it; `requiredBy` the
 * fragments and features whose `requires` name it. Both empty: the user added it in the overlay.
 */
export interface ResolvedFragment {
  readonly id: string;
  readonly version: string;
  readonly placement: FragmentPlacement;
  readonly activation: FragmentActivation;
  readonly via: readonly string[];
  readonly requiredBy: readonly string[];
  readonly snapshot: ContributionSnapshot;
  readonly [field: string]: unknown;
}

/** One feature of the resolved set, the application included. */
export interface ResolvedFeature {
  readonly id: string;
  readonly version: string;
  readonly via: readonly string[];
  readonly requiredBy: readonly string[];
  readonly [field: string]: unknown;
}

/** The host-written section: what the application and the overlay resolve to. */
export interface ResolvedSection {
  readonly features: readonly ResolvedFeature[];
  readonly fragments: readonly ResolvedFragment[];
  /** The features' setting defaults, the application's beating the features it includes. */
  readonly settings: Readonly<Record<string, unknown>>;
  /** The kernel's record of each installed fragment, by id. */
  readonly installed?: Readonly<Record<string, FragmentRecord>>;
  /** The migrations applied to each fragment's data, by id; kept while the data is. */
  readonly migrations?: Readonly<Record<string, MigrationState>>;
  readonly [field: string]: unknown;
}

/** The stored form of an app runtime (format 1). */
export interface RuntimeConfiguration {
  readonly $schema?: string;
  readonly formatVersion: number;
  readonly id: string;
  /** The application it was created from; absent for a blank app runtime. */
  readonly application?: { readonly id: string; readonly version: string };
  readonly overlay: RuntimeOverlay;
  readonly resolved: ResolvedSection;
  readonly [field: string]: unknown;
}

/** Why a runtime configuration was refused: a schema mismatch, a plain secret, a newer format. */
export class RuntimeConfigurationError extends Error {
  override readonly name = "RuntimeConfigurationError";
  constructor(readonly problems: readonly string[]) {
    super(`Invalid runtime configuration: ${problems.join("; ")}`);
  }
}

/**
 * The storage of an app runtime: the part of a Durable Object's storage every runtime offers
 * (values copied in and out). A test or a host without one uses `createMemoryRuntimeStorage`.
 */
export interface RuntimeStorage {
  get(key: string): unknown | Promise<unknown>;
  put(key: string, value: unknown): void | Promise<void>;
}

/** A `RuntimeStorage` in memory. Values are copied in and out. */
export function createMemoryRuntimeStorage(): RuntimeStorage {
  const values = new Map<string, unknown>();
  return {
    get: (key) => (values.has(key) ? structuredClone(values.get(key)) : undefined),
    put: (key, value) => {
      values.set(key, structuredClone(value));
    },
  };
}

const validator = new Validator(runtimeConfigurationSchemaV1 as never, "2020-12", false);

/**
 * The fields that hold secrets: a mount's `secret`, and any `secret` or `secrets` field elsewhere
 * in the overlay. Their values may only be `vault:` references. Other keys are never guessed at
 * by name (a `maxTokens` setting is not a secret); a fragment declares its secrets on the
 * `secrets` point, and the vault keeps them.
 */
const SECRET_FIELDS = new Set(["secret", "secrets"]);

/** Where the overlay holds a secret that is not a `vault:` reference. */
function plainSecrets(value: unknown, path: string, inSecret: boolean, out: string[]): void {
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) plainSecrets(item, `${path}/${i}`, inSecret, out);
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      plainSecrets(item, `${path}/${key}`, inSecret || SECRET_FIELDS.has(key), out);
    }
  } else if (inSecret && value !== null && value !== undefined) {
    if (typeof value !== "string" || !value.startsWith(VAULT_PREFIX) || value === VAULT_PREFIX) {
      out.push(`${path}: a secret is kept only as a ${VAULT_PREFIX} reference`);
    }
  }
}

/** The secrets in an overlay that are not `vault:` references, as problems. */
export function checkOverlaySecrets(overlay: unknown): string[] {
  const problems: string[] = [];
  plainSecrets(overlay, "#/overlay", false, problems);
  return problems;
}

/**
 * Check a runtime configuration against its schema, and that every secret in its overlay is a
 * `vault:` reference.
 */
export function validateRuntimeConfiguration(value: unknown): {
  valid: boolean;
  problems: string[];
} {
  const result = validator.validate(value);
  const problems = result.valid ? [] : [describeErrors(result.errors)];
  if (value && typeof value === "object" && "overlay" in value) {
    problems.push(...checkOverlaySecrets((value as { overlay: unknown }).overlay));
  }
  return { valid: problems.length === 0, problems };
}

/**
 * The forward migrations of the document, by the format they start from: each takes a document
 * of format N to N + 1. None exists yet: format 1 is the first.
 */
const MIGRATIONS: Readonly<
  Record<number, (document: Record<string, unknown>) => Record<string, unknown>>
> = {};

/** Bring a stored document to the current format. */
function migrate(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  let document = value as Record<string, unknown>;
  let version = document.formatVersion;
  if (typeof version !== "number" || !Number.isInteger(version)) return document;
  if (version > RUNTIME_CONFIGURATION_FORMAT_VERSION) {
    throw new RuntimeConfigurationError([
      `format ${version} is newer than this host reads (${RUNTIME_CONFIGURATION_FORMAT_VERSION})`,
    ]);
  }
  while (version < RUNTIME_CONFIGURATION_FORMAT_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new RuntimeConfigurationError([`no migration from format ${version}`]);
    document = { ...step(document), formatVersion: version + 1 };
    version += 1;
  }
  return document;
}

/**
 * The runtime configuration an app runtime's storage holds, migrated forward to the current
 * format and validated; `undefined` when the app runtime was never created. Unknown fields are
 * kept. Throws a `RuntimeConfigurationError` for a document this host cannot read.
 */
export async function loadRuntimeConfiguration(
  storage: RuntimeStorage,
): Promise<RuntimeConfiguration | undefined> {
  const stored = await storage.get(RUNTIME_CONFIGURATION_KEY);
  if (stored === undefined) return undefined;
  const document = migrate(stored);
  const { valid, problems } = validateRuntimeConfiguration(document);
  if (!valid) throw new RuntimeConfigurationError(problems);
  return document as RuntimeConfiguration;
}

/**
 * Store `document` as the app runtime's runtime configuration, unknown fields included. Refused,
 * nothing written, when it does not match its schema or holds a secret that is not a `vault:`
 * reference.
 */
export async function saveRuntimeConfiguration(
  storage: RuntimeStorage,
  document: RuntimeConfiguration,
): Promise<void> {
  const { valid, problems } = validateRuntimeConfiguration(document);
  if (!valid) throw new RuntimeConfigurationError(problems);
  await storage.put(RUNTIME_CONFIGURATION_KEY, document);
}
