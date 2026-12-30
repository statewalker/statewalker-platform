// A fragment's manifest, `fragment.json` (ADR fragment-manifest): what an index, a host and a
// consent screen read of a fragment without running it. The build writes it, never a person. Here:
// its type, its JSON Schema (published, `fragment.schema.json`), how it is made
// from the package, the definition's facts and the built files, and what a host reads of it.

import { checkJson } from "./json-check.js";

/** The version of the manifest's form that this platform writes, and the one it reads. */
export const MANIFEST_VERSION = 1;

export const FRAGMENT_HOSTS = ["node", "workerd", "cloudflare", "browser"] as const;
export type FragmentHost = (typeof FRAGMENT_HOSTS)[number];

/** What a file of the archive is: the three halves, and the client half's styles. */
export type FileRole = "runtime" | "server" | "client" | "styles";
/** Each role's file. A definition that holds its own server part lists `runtime.js` for both. */
export const ROLE_FILES = {
  runtime: ["runtime.js"],
  server: ["server.js", "runtime.js"],
  client: ["client.js"],
  styles: ["client.css"],
} as const satisfies Record<FileRole, readonly string[]>;

export interface ManifestFile {
  role: FileRole;
  file: string;
  /** In bytes. */
  size: number;
  /** All 64 hex digits. */
  sha256: string;
  /** Its static imports: what the host must provide for the module to load. */
  imports: string[];
  /** What it reaches only at run time (a dynamic `import()`, a guarded `require`). */
  optional?: string[];
}

export interface ManifestCommand {
  id: string;
  title: string;
  access: "read" | "write" | "admin";
  /** Whether agents may call it. */
  agents: boolean;
}

export interface ManifestRequirement {
  kind: string;
  /** The token's id: `<fragment id>/<name>`, or a shared name (`text`). */
  token: string;
  /** The fragment that provides it, and its range; absent for a shared name, which any fragment
   * may provide. */
  fragment?: string;
  range?: string;
}

/** `fragment.json`, version 1. */
export interface FragmentManifest {
  manifestVersion: 1;
  id: string;
  version: string;
  /** The fragment's package name. */
  package: string;
  /** In English, as the description. */
  title: string;
  description: string;
  /** Where a release was built from; absent from an archive built for development. */
  source?: { repository: string; commit: string };
  /** The range of platform versions it runs on. */
  platform: string;
  hosts: FragmentHost[];
  /** What it needs of other fragments. This field, `permissions.declared` and `commands` come from
   * running the definition: all three are absent when the builder's host could not (a release has
   * them). */
  requires?: ManifestRequirement[];
  permissions: {
    /** What the host holds it to: the bindings its server part gets, and no other. */
    enforced: { bindings: "loader"[] };
    /** What its publisher says, and no host checks. */
    declared?: {
      /** The network addresses it talks to. */
      network: string[];
      /** Its commands that only an administrator may run. */
      adminCommands: string[];
      /** Its commands that agents may call. */
      agentCommands: string[];
      /** The fragments it uses. */
      fragments: string[];
    };
  };
  commands?: ManifestCommand[];
  files: ManifestFile[];
  /** Raised by the author when older code cannot read the data this version writes. */
  dataVersion: number;
}

// ---- its JSON Schema --------------------------------------------------------------------------------

const TEXT = { type: "string", minLength: 1 } as const;
const TEXTS = { type: "array", items: TEXT } as const;
const SEMVER =
  "^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(-[0-9A-Za-z.-]+)?(\\+[0-9A-Za-z.-]+)?$";
const FRAGMENT_ID = "^[a-z0-9][a-z0-9.-]*$";
const object = (properties: Record<string, unknown>, optional: string[] = []) => ({
  type: "object",
  properties,
  required: Object.keys(properties).filter((name) => !optional.includes(name)),
});

/** The JSON Schema of `fragment.json` version 1. It leaves room for fields it does not name. */
export const FRAGMENT_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:statewalker:fragment-manifest:1",
  title: "A StateWalker fragment's manifest (fragment.json), version 1",
  description:
    "Written by the build, never by hand. A host ignores the fields it does not know, and refuses a manifestVersion it does not know.",
  ...object(
    {
      manifestVersion: { const: MANIFEST_VERSION },
      id: { type: "string", pattern: FRAGMENT_ID },
      version: { type: "string", pattern: SEMVER },
      package: TEXT,
      title: TEXT,
      description: { type: "string" },
      source: object({
        repository: TEXT,
        commit: { type: "string", pattern: "^([0-9a-f]{40}|[0-9a-f]{64})$" },
      }),
      platform: TEXT,
      hosts: {
        type: "array",
        items: { enum: [...FRAGMENT_HOSTS] },
        minItems: 1,
        uniqueItems: true,
      },
      requires: {
        type: "array",
        items: {
          ...object(
            {
              kind: TEXT,
              token: TEXT,
              fragment: { type: "string", pattern: FRAGMENT_ID },
              range: TEXT,
            },
            ["fragment", "range"],
          ),
          dependentRequired: { fragment: ["range"], range: ["fragment"] },
        },
      },
      permissions: object(
        {
          enforced: object({ bindings: { type: "array", items: { enum: ["loader"] } } }),
          declared: object({
            network: TEXTS,
            adminCommands: TEXTS,
            agentCommands: TEXTS,
            fragments: TEXTS,
          }),
        },
        ["declared"],
      ),
      commands: {
        type: "array",
        items: object({
          id: TEXT,
          title: TEXT,
          access: { enum: ["read", "write", "admin"] },
          agents: { type: "boolean" },
        }),
      },
      files: {
        type: "array",
        minItems: 1,
        items: {
          ...object(
            {
              role: { enum: Object.keys(ROLE_FILES) },
              file: TEXT,
              size: { type: "integer", minimum: 0 },
              sha256: { type: "string", pattern: "^[0-9a-f]{64}$" },
              imports: TEXTS,
              optional: TEXTS,
            },
            ["optional"],
          ),
          // each role has its file's name
          oneOf: Object.entries(ROLE_FILES).map(([role, files]) => ({
            properties: { role: { const: role }, file: { enum: [...files] } },
          })),
        },
        contains: { properties: { role: { const: "runtime" } } },
      },
      dataVersion: { type: "integer", minimum: 1 },
    },
    ["source", "requires", "commands"],
  ),
};

/** `value` as a manifest this host reads. Fields it does not know stay, unread. Throws on another
 * `manifestVersion`, and on a form that is not the schema's. */
export function readManifest(value: unknown): FragmentManifest {
  const manifest = value as FragmentManifest | undefined;
  const name = typeof manifest?.id === "string" ? manifest.id : "fragment.json";
  if (manifest?.manifestVersion !== MANIFEST_VERSION)
    throw new Error(
      `${name}: its manifest is of version ${JSON.stringify(manifest?.manifestVersion)}, and this host reads version ${MANIFEST_VERSION}; it may need a newer platform`,
    );
  const [problem] = checkJson(FRAGMENT_SCHEMA, manifest);
  if (problem)
    throw new Error(`${name}: its manifest is not valid at ${problem.at}: ${problem.message}`);
  const roles = manifest.files.map((f) => f.role);
  if (new Set(roles).size !== roles.length)
    throw new Error(`${name}: its manifest lists two files of one role`);
  return manifest;
}

/** The manifest as `fragment.json` holds it: what its SHA-256 is of. */
export const manifestText = (manifest: FragmentManifest): string =>
  `${JSON.stringify(manifest, null, 2)}\n`;

// ---- making one -------------------------------------------------------------------------------------

/** What only running the definition says (`definitionFacts`). */
export interface DeclaredFacts {
  title?: string;
  commands: ManifestCommand[];
  requires: { kind: string; token: string }[];
}

/** What a fragment's definition says that its archive repeats. */
export interface FragmentFacts {
  id: string;
  /** Its client half's module (`client.source`), relative to `src/`. */
  client?: string;
  /** Whether its server half declares the binding `loader`. */
  loader?: boolean;
  /** Whether the definition holds its server part itself (`server`). */
  server?: boolean;
  /** Absent when the definition was read without running it. */
  declared?: DeclaredFacts;
}

/** What the author says in `package.json`, under `statewalker`, every field optional. */
export interface FragmentAuthoring {
  /** The hosts it runs on: all, unless it says fewer. */
  hosts?: FragmentHost[];
  /** The network addresses it talks to. */
  network?: string[];
  /** Raised when older code cannot read the data this version writes: 1 at first. */
  dataVersion?: number;
  /** The range of a fragment it requires, by the fragment's id, where no dependency of the package
   * says it. One whose tokens the definition does not require comes along all the same: an
   * application lists its fragments here. */
  requires?: Record<string, string>;
}

/** The fields of the fragment's `package.json` that the archive repeats. */
export interface FragmentPackage {
  name: string;
  version?: string;
  description?: string;
  exports?: Record<string, unknown>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  statewalker?: FragmentAuthoring;
}

const PLATFORM_PACKAGE = "@statewalker/core.sdk";
/** The version of a fragment that has none yet. */
export const NO_VERSION = "0.0.0";
/** The range of what no package says: any version. No release has one. */
const ANY = "*";

/** The package of the fragment `id`, by the platform's naming rule. */
const packageOf = (id: string) =>
  `@statewalker/${id.startsWith("org.statewalker.") ? `fragment.${id.slice("org.statewalker.".length)}` : id}`;

const VERSION_ELSEWHERE = /^(catalog:.*|workspace:[\^~*]?)$/;

/** The dependencies of `pkg` whose range says only where the version is (`workspace:^`,
 * `catalog:`): the builder looks each version up, for `fragmentManifest`. */
export const unversionedDependencies = (pkg: FragmentPackage): string[] =>
  Object.entries({ ...pkg.peerDependencies, ...pkg.dependencies })
    .filter(([, range]) => VERSION_ELSEWHERE.test(range))
    .map(([name]) => name);

function rangeOf(pkg: FragmentPackage, name: string, versions: Record<string, string>): string {
  const range = pkg.dependencies?.[name] ?? pkg.peerDependencies?.[name];
  if (range === undefined) return ANY;
  if (!VERSION_ELSEWHERE.test(range)) return range.replace(/^workspace:/, "");
  const version = versions[name];
  if (!version) return ANY;
  // a caret by default, as a catalog's range is not in the package
  const sign = { "workspace:~": "~", "workspace:*": "" }[range] ?? "^";
  return `${sign}${version}`;
}

/** The manifest of the fragment whose package is `pkg`, with its built `files`. `versions`: those of
 * `unversionedDependencies`, by package; `source`: a release's. */
export function fragmentManifest(o: {
  pkg: FragmentPackage;
  facts: FragmentFacts;
  files: ManifestFile[];
  versions?: Record<string, string>;
  source?: FragmentManifest["source"];
}): FragmentManifest {
  const { pkg, facts, files, versions = {}, source } = o;
  const { declared } = facts;
  const author = pkg.statewalker ?? {};
  const requires = declared?.requires.map(({ kind, token }): ManifestRequirement => {
    if (!token.includes("/")) return { kind, token };
    const fragment = token.slice(0, token.indexOf("/"));
    const range = author.requires?.[fragment] ?? rangeOf(pkg, packageOf(fragment), versions);
    return { kind, token, fragment, range };
  });
  for (const [fragment, range] of Object.entries(author.requires ?? {}))
    if (requires && !requires.some((r) => r.fragment === fragment))
      requires.push({ kind: "fragment", token: fragment, fragment, range });
  const ids = (commands: ManifestCommand[]) => commands.map((c) => c.id);
  return {
    manifestVersion: MANIFEST_VERSION,
    id: facts.id,
    version: pkg.version ?? NO_VERSION,
    package: pkg.name,
    title: declared?.title || facts.id,
    description: pkg.description ?? "",
    ...(source ? { source } : {}),
    platform: rangeOf(pkg, PLATFORM_PACKAGE, versions),
    hosts: author.hosts ?? [...FRAGMENT_HOSTS],
    ...(requires ? { requires } : {}),
    permissions: {
      enforced: { bindings: facts.loader ? ["loader"] : [] },
      ...(declared && requires
        ? {
            declared: {
              network: author.network ?? [],
              adminCommands: ids(declared.commands.filter((c) => c.access === "admin")),
              agentCommands: ids(declared.commands.filter((c) => c.agents)),
              fragments: [...new Set(requires.flatMap((r) => r.fragment ?? []))].sort(),
            },
          }
        : {}),
    },
    ...(declared ? { commands: declared.commands } : {}),
    files,
    dataVersion: author.dataVersion ?? 1,
  };
}

/** Throws when `manifest` can't be a release: its version, its source, or a range nobody gave. */
export function checkRelease(manifest: FragmentManifest): void {
  readManifest(manifest);
  const { id } = manifest;
  if (manifest.version === NO_VERSION)
    throw new Error(`${id}: a release needs a version, and package.json has ${NO_VERSION}`);
  if (!manifest.source) throw new Error(`${id}: a release names its source repository and commit`);
  if (!manifest.commands || !manifest.requires || !manifest.permissions.declared)
    throw new Error(`${id}: a release says its commands, its requirements and its permissions`);
  if (manifest.platform === ANY)
    throw new Error(`${id}: package.json has no dependency on ${PLATFORM_PACKAGE}, for its range`);
  const open = manifest.requires.find((r) => r.range === ANY);
  if (open?.fragment)
    throw new Error(
      `${id}: it requires ${open.token}, and package.json gives no range for ${open.fragment} (a dependency on ${packageOf(open.fragment)}, or statewalker.requires)`,
    );
}
