import semver from "semver";
import { FragmentInstallError } from "./errors.js";
import type { FeatureManifest } from "./feature.js";
import { ASPECTS, type FragmentFiles, type FragmentManifest } from "./manifest.js";
import { readAspectFiles, readManifest } from "./parse-manifest.js";
import type {
  ContributionSnapshot,
  FragmentActivation,
  ResolvedFeature,
  ResolvedFragment,
  RuntimeOverlay,
} from "./runtime-configuration.js";

/** One fragment version the host's catalog offers. */
export interface CatalogFragment {
  readonly manifest: FragmentManifest;
  /** `eager` when the fragment opted in to activation at wake; `lazy` by default. */
  readonly activation?: FragmentActivation;
  /** Its contributions, as its manifests declare them; none by default. */
  readonly snapshot?: ContributionSnapshot;
}

/** The host's catalog: every version of every feature (applications included) and fragment. */
export interface RuntimeCatalog {
  readonly features: readonly FeatureManifest[];
  readonly fragments: readonly CatalogFragment[];
}

/**
 * A catalog entry from a fragment archive's root files: its manifest, and a snapshot whose
 * extensions are those its aspect files declare (each tagged with its aspect). Throws a
 * `FragmentInstallError` for an archive the kernel would refuse to read.
 */
export function catalogFragmentOf(files: FragmentFiles): CatalogFragment {
  const { manifest, refusal } = readManifest(files);
  if (!manifest) throw new FragmentInstallError([refusal]);
  const { aspects, refusals } = readAspectFiles(files, manifest);
  if (refusals.length > 0) throw new FragmentInstallError(refusals);
  const extensions = ASPECTS.flatMap((aspect) =>
    (aspects[aspect]?.extensions ?? []).map((extension) => ({ aspect, ...extension })),
  );
  return { manifest, snapshot: { commands: [], adapters: [], extensions } };
}

/** Why a resolution failed. */
export type ResolutionErrorCode =
  /** No version satisfies every range naming the item. */
  | "conflict"
  /** A required item (not optional) is not in the catalog, or none of its versions fits. */
  | "missing"
  /** The overlay excludes an item something requires. */
  | "excluded";

/**
 * A resolution that failed: nothing was created. `paths` are the include or requirement paths
 * that clash, each from its root (the application's id, or `overlay`) to the item.
 */
export class RuntimeResolutionError extends Error {
  override readonly name = "RuntimeResolutionError";
  constructor(
    readonly code: ResolutionErrorCode,
    /** The feature or fragment that cannot be resolved. */
    readonly id: string,
    readonly paths: readonly (readonly string[])[],
    message: string,
  ) {
    super(message);
  }
}

/** What to resolve: an application (or none, for a blank app runtime) and the user's overlay. */
export interface ResolveInput {
  /** The application: its id, and the version or range to take (the highest one by default). */
  readonly application?: {
    readonly id: string;
    readonly version?: string;
    readonly range?: string;
  };
  readonly overlay?: RuntimeOverlay;
}

/** What an application and an overlay resolve to. */
export interface Resolution {
  /** The application at the exact version taken; absent for a blank app runtime. */
  readonly application?: { readonly id: string; readonly version: string };
  readonly features: readonly ResolvedFeature[];
  readonly fragments: readonly ResolvedFragment[];
  /** The features' setting defaults: a nearer feature (the application first) wins. */
  readonly settings: Readonly<Record<string, unknown>>;
}

type Kind = "feature" | "fragment";

/** One way an item is reached: from a root, by an include, or by a requirement. */
interface Edge {
  readonly kind: Kind;
  readonly id: string;
  readonly range: string;
  readonly optional: boolean;
  readonly relation: "root" | "include" | "require";
  /** The feature or fragment the edge leaves; none for a root. */
  readonly from?: string;
  /** From the root to the item. */
  readonly path: readonly string[];
}

const RANGE_OPTIONS = { includePrerelease: true };
const ANY = "*";
const OVERLAY = "overlay";
const EMPTY_SNAPSHOT: ContributionSnapshot = { commands: [], adapters: [], extensions: [] };
/** More rounds than any real include graph needs to settle. */
const MAX_ROUNDS = 100;

const keyOf = (kind: Kind, id: string) => `${kind}:${id}`;
const showPath = (path: readonly string[]) => path.join(" > ");
/** The application's paths before the overlay's, so errors read from the template outwards. */
const byRoot = (a: Edge, b: Edge) => Number(a.path[0] === OVERLAY) - Number(b.path[0] === OVERLAY);
const sorted = (values: Iterable<string>) => [...new Set(values)].sort();

/**
 * Flatten an application and an overlay against the host's catalog: application → features →
 * fragments. Each item appears once, at the highest version satisfying every range naming it.
 * A missing optional include is skipped; a missing `requires` is added, `requiredBy` naming what
 * needs it; excluded features and fragments are not entered, so what only they brought in goes.
 * Fails with a `RuntimeResolutionError` naming the paths that clash.
 */
export function resolveRuntime(catalog: RuntimeCatalog, input: ResolveInput): Resolution {
  const features = new Map<string, FeatureManifest[]>();
  for (const f of catalog.features) {
    if (semver.valid(f.version)) features.set(f.id, [...(features.get(f.id) ?? []), f]);
  }
  const fragments = new Map<string, CatalogFragment[]>();
  for (const f of catalog.fragments) {
    const { id, version } = f.manifest;
    if (semver.valid(version)) fragments.set(id, [...(fragments.get(id) ?? []), f]);
  }
  const versionsOf = (kind: Kind, id: string): string[] =>
    kind === "feature"
      ? (features.get(id) ?? []).map((f) => f.version)
      : (fragments.get(id) ?? []).map((f) => f.manifest.version);
  const featureAt = (id: string, version: string) =>
    features.get(id)?.find((f) => f.version === version);
  const fragmentAt = (id: string, version: string) =>
    fragments.get(id)?.find((f) => f.manifest.version === version);
  const highest = (versions: string[], ranges: readonly string[]) =>
    versions
      .filter((v) => ranges.every((r) => semver.satisfies(v, r, RANGE_OPTIONS)))
      .sort(semver.rcompare)[0];

  const overlay = input.overlay ?? {};
  const excluded = {
    feature: new Set(overlay.features?.exclude ?? []),
    fragment: new Set(overlay.fragments?.exclude ?? []),
  };
  const roots: Edge[] = [];
  if (input.application) {
    const { id, version, range } = input.application;
    roots.push({
      kind: "feature",
      id,
      range: version ?? range ?? ANY,
      optional: false,
      relation: "root",
      path: [id],
    });
  }
  for (const kind of ["feature", "fragment"] as const) {
    for (const { id, range } of overlay[kind === "feature" ? "features" : "fragments"]?.add ?? []) {
      if (excluded[kind].has(id)) continue;
      roots.push({
        kind,
        id,
        range: range ?? ANY,
        optional: false,
        relation: "root",
        path: [OVERLAY, id],
      });
    }
  }

  /**
   * Walk the graph breadth first from the roots, each item expanded once at the version
   * `chosen` holds for it. An item the last round decided to skip (in `decided`, not in `chosen`)
   * is not expanded, so nothing it would bring in enters; one reached for the first time is
   * expanded at the highest version its first edge allows, until the next round decides it: every edge reaching an item,
   * the setting defaults (nearer features first), and the excluded items something requires.
   */
  function walk(chosen: ReadonlyMap<string, string>, decided: ReadonlySet<string>) {
    const edges = new Map<string, Edge[]>();
    const settings: Record<string, unknown> = {};
    const excludedRequired: Edge[] = [];
    const expanded = new Set<string>();
    const queue = [...roots];
    for (let edge = queue.shift(); edge; edge = queue.shift()) {
      if (excluded[edge.kind].has(edge.id) && edge.relation !== "root") {
        if (edge.relation === "require") excludedRequired.push(edge);
        continue;
      }
      const key = keyOf(edge.kind, edge.id);
      edges.set(key, [...(edges.get(key) ?? []), edge]);
      if (expanded.has(key)) continue;
      expanded.add(key);
      const version = decided.has(key)
        ? chosen.get(key)
        : highest(versionsOf(edge.kind, edge.id), [edge.range]);
      if (version === undefined) continue;
      const next = (
        kind: Kind,
        id: string,
        relation: Edge["relation"],
        range?: string,
        optional = false,
      ) =>
        queue.push({
          kind,
          id,
          range: range ?? ANY,
          optional,
          relation,
          from: edge.id,
          path: [...edge.path, id],
        });
      if (edge.kind === "feature") {
        const feature = featureAt(edge.id, version);
        for (const [key, value] of Object.entries(feature?.settings ?? {})) {
          if (!(key in settings)) settings[key] = value;
        }
        for (const item of feature?.includes ?? []) {
          if ("fragment" in item)
            next("fragment", item.fragment, "include", item.range, item.optional);
          else next("feature", item.feature, "include", item.range, item.optional);
        }
        for (const item of feature?.requires ?? []) {
          if ("fragment" in item) next("fragment", item.fragment, "require", item.range);
          else next("feature", item.feature, "require", item.range);
        }
      } else {
        const fragment = fragmentAt(edge.id, version);
        for (const [id, range] of Object.entries(fragment?.manifest.requires ?? {})) {
          next("fragment", id, "require", range);
        }
      }
    }
    return { edges, settings, excludedRequired };
  }

  /** The version every edge reaching an item allows, `undefined` to skip it, or the failure. */
  function decide(kind: Kind, id: string, reaching: Edge[]): string | undefined {
    const versions = versionsOf(kind, id);
    const all = [...reaching].sort(byRoot);
    const mandatory = all.filter((e) => !e.optional);
    if (mandatory.length === 0) {
      return (
        highest(
          versions,
          all.map((e) => e.range),
        ) ?? undefined
      );
    }
    const fits =
      highest(
        versions,
        all.map((e) => e.range),
      ) ??
      highest(
        versions,
        mandatory.map((e) => e.range),
      );
    if (fits !== undefined) return fits;
    const unmet = mandatory.find((e) => highest(versions, [e.range]) === undefined);
    if (unmet) {
      const paths = mandatory
        .filter((e) => highest(versions, [e.range]) === undefined)
        .map((e) => e.path);
      throw new RuntimeResolutionError(
        "missing",
        id,
        paths,
        versions.length === 0
          ? `The ${kind} "${id}" is not in the catalog, needed by ${paths.map(showPath).join(" and ")}`
          : `No version of the ${kind} "${id}" fits "${unmet.range}" (${showPath(unmet.path)})`,
      );
    }
    for (const [i, a] of mandatory.entries()) {
      for (const b of mandatory.slice(i + 1)) {
        if (highest(versions, [a.range, b.range]) === undefined) {
          throw new RuntimeResolutionError(
            "conflict",
            id,
            [a.path, b.path],
            `No version of the ${kind} "${id}" satisfies both "${a.range}" (${showPath(a.path)}) and "${b.range}" (${showPath(b.path)})`,
          );
        }
      }
    }
    const paths = mandatory.map((e) => e.path);
    throw new RuntimeResolutionError(
      "conflict",
      id,
      paths,
      `No version of the ${kind} "${id}" satisfies every range: ${mandatory.map((e) => `"${e.range}" (${showPath(e.path)})`).join(", ")}`,
    );
  }

  let chosen = new Map<string, string>();
  let decided = new Set<string>();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { edges, settings, excludedRequired } = walk(chosen, decided);
    const next = new Map<string, string>();
    for (const [key, reaching] of edges) {
      const [kind, id] = [key.slice(0, key.indexOf(":")) as Kind, key.slice(key.indexOf(":") + 1)];
      const version = decide(kind, id, reaching);
      if (version !== undefined) next.set(key, version);
    }
    // Settled once every item reached was decided last round, each at the same version: the walk
    // then expanded only what the decisions keep.
    const settled =
      edges.size === decided.size &&
      [...edges.keys()].every((k) => decided.has(k)) &&
      next.size === chosen.size &&
      [...next].every(([k, v]) => chosen.get(k) === v);
    if (!settled) {
      chosen = next;
      decided = new Set(edges.keys());
      continue;
    }
    const first = excludedRequired[0];
    if (first) {
      throw new RuntimeResolutionError(
        "excluded",
        first.id,
        [first.path, [OVERLAY, "exclude", first.id]],
        `The overlay excludes the ${first.kind} "${first.id}", which ${showPath(first.path)} requires`,
      );
    }
    return build(chosen, edges, settings);
  }
  throw new Error("The resolution of the app runtime does not settle");

  function build(
    chosen: ReadonlyMap<string, string>,
    edges: ReadonlyMap<string, Edge[]>,
    settings: Record<string, unknown>,
  ): Resolution {
    const relations = (key: string) => {
      const reaching = edges.get(key) ?? [];
      const from = (relation: Edge["relation"]) =>
        sorted(
          reaching.filter((e) => e.relation === relation && e.from).map((e) => e.from as string),
        );
      return { via: from("include"), requiredBy: from("require") };
    };
    const resolvedFeatures: ResolvedFeature[] = [];
    const resolvedFragments: ResolvedFragment[] = [];
    for (const [key, version] of [...chosen].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const id = key.slice(key.indexOf(":") + 1);
      if (key.startsWith("feature:")) {
        resolvedFeatures.push({ id, version, ...relations(key) });
        continue;
      }
      const entry = fragmentAt(id, version) as CatalogFragment;
      resolvedFragments.push({
        id,
        version,
        placement: entry.manifest.aspects.server ? "instance" : "process",
        activation: entry.activation ?? "lazy",
        ...relations(key),
        snapshot: structuredClone(entry.snapshot ?? EMPTY_SNAPSHOT),
      });
    }
    const application = input.application;
    const applicationVersion = application && chosen.get(keyOf("feature", application.id));
    return {
      ...(application && applicationVersion
        ? { application: { id: application.id, version: applicationVersion } }
        : {}),
      features: resolvedFeatures,
      fragments: resolvedFragments,
      settings,
    };
  }
}
