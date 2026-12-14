import { Validator } from "@cfworker/json-schema";
import semver from "semver";
import { parseJsonc } from "./parse-manifest.js";
import { describeErrors } from "./validation.js";

/** The file name of a feature's manifest. */
export const FEATURE_FILE = "feature.jsonc";

/** A fragment id: two or more dot-separated lowercase segments (`org.example.fragment-notes`). */
const ID_PATTERN = "^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z](?:[a-z0-9-]*[a-z0-9])?)+$";

/** A setting key a feature sets a default for: `<fragment-id>/<key>`. */
export const SETTING_KEY_PATTERN =
  "^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z](?:[a-z0-9-]*[a-z0-9])?)+/[A-Za-z0-9_.-]+$";

/**
 * The JSON Schema (2020-12) of `feature.jsonc`, version 1: a code-free, versioned definition
 * that includes fragments and other features, requires others without including them, and sets
 * setting defaults for what it includes. An application is a feature with a `brand` (and a
 * default `layout`). The package ships the same document as `schemas/feature.v1.schema.json`;
 * as for fragments, the version comes from the file name its `$schema` ends with.
 */
export const featureManifestSchemaV1 = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Feature manifest (feature.jsonc), version 1",
  type: "object",
  required: ["$schema", "id", "version"],
  additionalProperties: false,
  properties: {
    $schema: {
      description: "The URL or path of this schema; its file name carries the version.",
      type: "string",
      pattern: "(^|/)feature\\.v1\\.schema\\.json$",
    },
    id: {
      description: "Reverse-domain id, never changed (org.example.feature-files).",
      type: "string",
      pattern: ID_PATTERN,
    },
    version: { description: "The feature's version (semver).", type: "string", minLength: 1 },
    name: { type: "string" },
    description: { type: "string" },
    includes: {
      description:
        "What the feature brings in: fragments and other features, each with a semver range (any version when absent), optionally marked optional (skipped when the catalog lacks it).",
      type: "array",
      items: { $ref: "#/$defs/include" },
    },
    requires: {
      description:
        "Fragments and features this one needs without including them: added to an app runtime as required by this feature when nothing includes them.",
      type: "array",
      items: { $ref: "#/$defs/requirement" },
    },
    settings: {
      description: "Setting defaults for what the feature includes, keyed <fragment-id>/<key>.",
      type: "object",
      propertyNames: { pattern: SETTING_KEY_PATTERN },
    },
    brand: {
      description:
        "An application's brand (name, icons, colours): a feature with one is an application.",
      type: "object",
    },
    layout: { description: "An application's default layout.", type: "object" },
  },
  $defs: {
    range: { description: "A semver range.", type: "string", minLength: 1 },
    include: {
      oneOf: [
        {
          type: "object",
          required: ["fragment"],
          additionalProperties: false,
          properties: {
            fragment: { type: "string", pattern: ID_PATTERN },
            range: { $ref: "#/$defs/range" },
            optional: { type: "boolean" },
          },
        },
        {
          type: "object",
          required: ["feature"],
          additionalProperties: false,
          properties: {
            feature: { type: "string", pattern: ID_PATTERN },
            range: { $ref: "#/$defs/range" },
            optional: { type: "boolean" },
          },
        },
      ],
    },
    requirement: {
      oneOf: [
        {
          type: "object",
          required: ["fragment"],
          additionalProperties: false,
          properties: {
            fragment: { type: "string", pattern: ID_PATTERN },
            range: { $ref: "#/$defs/range" },
          },
        },
        {
          type: "object",
          required: ["feature"],
          additionalProperties: false,
          properties: {
            feature: { type: "string", pattern: ID_PATTERN },
            range: { $ref: "#/$defs/range" },
          },
        },
      ],
    },
  },
} as const;

/** One item a feature includes: a fragment or a feature, at a range, maybe optional. */
export type FeatureInclude =
  | { readonly fragment: string; readonly range?: string; readonly optional?: boolean }
  | { readonly feature: string; readonly range?: string; readonly optional?: boolean };

/** One item a feature requires without including it. */
export type FeatureRequirement =
  | { readonly fragment: string; readonly range?: string }
  | { readonly feature: string; readonly range?: string };

/** The content of a `feature.jsonc`, version 1. */
export interface FeatureManifest {
  readonly $schema: string;
  readonly id: string;
  readonly version: string;
  readonly name?: string;
  readonly description?: string;
  readonly includes?: readonly FeatureInclude[];
  readonly requires?: readonly FeatureRequirement[];
  /** Setting defaults, keyed `<fragment-id>/<key>`. */
  readonly settings?: Readonly<Record<string, unknown>>;
  /** An application's brand: a feature with one is an application. */
  readonly brand?: Readonly<Record<string, unknown>>;
  /** An application's default layout. */
  readonly layout?: Readonly<Record<string, unknown>>;
}

/** Why a `feature.jsonc` was refused. */
export class FeatureManifestError extends Error {
  override readonly name = "FeatureManifestError";
  constructor(
    message: string,
    /** The feature's id, when the manifest names one. */
    readonly id?: string,
  ) {
    super(message);
  }
}

/** Whether a feature is an application: it carries a brand. */
export function isApplication(feature: FeatureManifest): boolean {
  return feature.brand !== undefined;
}

const RANGE_OPTIONS = { includePrerelease: true };

const validators = new Map<number, Validator>([
  [1, new Validator(featureManifestSchemaV1 as never, "2020-12", false)],
]);

/**
 * Read and validate a `feature.jsonc`: JSONC, then the JSON Schema its `$schema` names, then
 * the semver fields the schema cannot check. Throws a `FeatureManifestError` naming what is
 * wrong.
 */
export function readFeatureManifest(text: string): FeatureManifest {
  const { value, error } = parseJsonc(text);
  if (error) throw new FeatureManifestError(`${FEATURE_FILE} does not parse: ${error}`);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new FeatureManifestError(`${FEATURE_FILE} is not an object`);
  }
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === "string" ? raw.id : undefined;
  const schema = typeof raw.$schema === "string" ? raw.$schema : undefined;
  if (!schema) throw new FeatureManifestError(`${FEATURE_FILE} has no $schema`, id);
  const version = /(?:^|\/)feature\.v(\d+)\.schema\.json$/.exec(schema)?.[1];
  const validator = version === undefined ? undefined : validators.get(Number(version));
  if (!validator) throw new FeatureManifestError(`Unknown feature schema "${schema}"`, id);
  const result = validator.validate(raw);
  if (!result.valid) {
    throw new FeatureManifestError(
      `${FEATURE_FILE} does not match its schema: ${describeErrors(result.errors)}`,
      id,
    );
  }
  const manifest = raw as unknown as FeatureManifest;
  if (!semver.valid(manifest.version)) {
    throw new FeatureManifestError(`version "${manifest.version}" is not a semver version`, id);
  }
  for (const item of [...(manifest.includes ?? []), ...(manifest.requires ?? [])]) {
    if (item.range !== undefined && !semver.validRange(item.range, RANGE_OPTIONS)) {
      const target = "fragment" in item ? item.fragment : item.feature;
      throw new FeatureManifestError(
        `the range of "${target}", "${item.range}", is not a semver range`,
        id,
      );
    }
  }
  return manifest;
}
