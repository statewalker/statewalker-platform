// The public contract of the fragment that shows what this app runtime runs and changes it
// (statewalker/statewalker-root#966; ADRs fragment-installation and
// fragment-archives-in-git-repositories): the fragments here, the repositories where others are
// found, and what the owner installs, updates and removes. Agents look and propose; no command that
// changes something is exposed to them.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "system.fragments";
const { adapter, change, command, key } = declare(ID);

/** The setting that lists the repositories, in the order they are asked: the workspace's, then its
 * owner's own (the User scope), then those the application comes with. */
export const REPOSITORIES = "repositories";

const Id = s.string({
  pattern: /^[a-z0-9][a-z0-9.-]*$/,
  maxLength: 200,
  description: "A fragment's id",
});
const Repository = s.string({
  pattern: /^(https?:\/\/\S+|resource:\/\/\S.*)$/,
  maxLength: 2_000,
  description:
    "A git repository's address (https://…), or a folder's URI in any storage of this workspace (resource://…): a git repository, or a folder of git repositories and git bundles (*.bundle)",
});
const Prereleases = s.optional(s.boolean({ description: "Test versions too" }));
const Version = s.string({ maxLength: 100, description: "A version (1.4.0)" });

const Refused = s.object({ reason: s.string() }, { description: "{reason}" });

const ProblemSchema = s.object({
  repository: s.string(),
  message: s.string({ description: "Why it, or a part of it, was passed over" }),
});
export type RepositoryProblem = Infer<typeof ProblemSchema>;

const PresentSchema = s.object({
  id: s.string(),
  title: s.string(),
  version: s.optional(s.string()),
  own: s.boolean({ description: "One of the host's own: it changes with the application only" }),
  repository: s.optional(s.string({ description: "Where it was installed from" })),
  development: s.optional(
    s.boolean({ description: "A development build: each new one of its repository replaces it" }),
  ),
  previous: s.optional(s.string({ description: "The version a rollback goes back to" })),
});
export type PresentFragment = Infer<typeof PresentSchema>;

/** What this runtime runs. */
export const ListFragments = command("list", {
  title: "Fragments",
  description:
    "Lists the fragments (the features) this application runs, with their versions, and whether more can be installed.",
  categories: ["Workspace"],
  tags: ["fragments.read"],
  keywords: ["features", "extensions", "plugins", "installed"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({
    platform: s.string({ description: "The platform's version" }),
    installs: s.enum(["on", "off", "none"], {
      description:
        "Whether this host runs fragments it was not built with: off until its operator allows it, none where it cannot",
    }),
    fragments: s.array(PresentSchema),
    blocked: s.array(s.string(), { description: "The ids that may not be installed" }),
    failed: s.optional(s.string({ description: "Why the last change did not apply" })),
  }),
});

const PlaceSchema = s.object({
  uri: s.string(),
  scope: s.enum(["workspace", "user", "application"], {
    description:
      "Whose it is: this workspace's, its owner's own (in all of theirs), or the application's",
  }),
});
export type Place = Infer<typeof PlaceSchema>;
const PlacesSchema = s.object({ repositories: s.array(PlaceSchema) });

/** The repositories, in the order they are asked. */
export const ListRepositories = command("repositories", {
  title: "Repositories",
  description: "Lists the repositories that fragments can be installed from.",
  categories: ["Workspace"],
  tags: ["fragments.read"],
  keywords: ["marketplace", "catalog", "source"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: PlacesSchema,
});

/** Adds a repository, or moves one. */
export const AddRepository = command("add-repository", {
  title: "Add a repository",
  categories: ["Workspace"],
  tags: ["fragments.manage"],
  access: "admin",
  input: {
    uri: Repository,
    scope: s.optional(
      s.enum(["workspace", "user"], {
        description:
          "Whose it is: an address is by default the owner's own, for all their workspaces, a folder this workspace's",
      }),
    ),
    first: s.optional(s.boolean({ description: "Asked before the others of its scope" })),
  },
  output: PlacesSchema,
  errors: { refused: Refused },
});

export const RemoveRepository = command("remove-repository", {
  title: "Remove a repository",
  categories: ["Workspace"],
  tags: ["fragments.manage"],
  access: "admin",
  input: {
    uri: Repository,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: PlacesSchema,
  errors: {
    "not-found": s.object({ uri: s.string() }, { description: "No such repository here: {uri}" }),
  },
});

const OfferSchema = s.object({
  id: s.string(),
  title: s.string(),
  description: s.string(),
  version: s.optional(s.string({ description: "The newest; absent when only an index names it" })),
  repository: s.string(),
  installed: s.optional(s.string({ description: "The version here" })),
});
export type Offer = Infer<typeof OfferSchema>;

/** The fragments the repositories have, each from the first repository that has it. */
export const SearchFragments = command("search", {
  title: "Search for fragments",
  description: "Finds fragments to install in the known repositories.",
  categories: ["Workspace"],
  tags: ["fragments.read"],
  keywords: ["marketplace", "extensions", "plugins", "features"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    query: s.optional(
      s.string({ maxLength: 200, description: "Words of an id, a title or a description" }),
    ),
    prereleases: Prereleases,
  },
  output: s.object({ fragments: s.array(OfferSchema), problems: s.array(ProblemSchema) }),
});

const Build = s.optional(
  s.string({
    pattern: /^resource:\/\/\S.*$/,
    maxLength: 2_000,
    description:
      "The folder of a repository of builds: its newest development build, and from then on each new one as it is built",
  }),
);
const Wanted = s.array(
  s.object({
    id: Id,
    build: Build,
    range: s.optional(
      s.string({
        maxLength: 200,
        description: "The versions that will do (^1.4.0); any by default",
      }),
    ),
  }),
  { minItems: 1, maxItems: 100, description: "What is asked for; what it needs comes along" },
);

const Texts = s.array(s.string());
const PermissionsSchema = s.object({
  bindings: s.array(s.string(), { description: "What the host holds it to" }),
  page: s.boolean({
    description: "Whether it has code for its views, which runs in the owner's page as the owner",
  }),
  network: s.optional(Texts),
  adminCommands: s.optional(Texts),
  agentCommands: s.optional(Texts),
  fragments: s.optional(Texts),
});
const ReleaseSchema = s.object({
  id: s.string(),
  title: s.string(),
  description: s.string(),
  version: s.string(),
  from: s.optional(s.string({ description: "The version it replaces" })),
  requiredBy: s.array(s.string(), { description: "Who needs it; empty for one asked for" }),
  repository: s.string(),
  commit: s.string(),
  manifest: s.string({ description: "The SHA-256 of its fragment.json" }),
  size: s.number({ description: "In bytes" }),
  permissions: PermissionsSchema,
  adds: s.array(s.string(), {
    description: "For an update: what its publisher says it does that the version here did not",
  }),
  development: s.optional(
    s.boolean({
      description: "A development build: each new one replaces it without asking again",
    }),
  ),
  signed: s.literal(false, { description: "Signatures are not checked yet" }),
});
/** A release as the owner is asked about it. */
export type PlannedRelease = Infer<typeof ReleaseSchema>;

const Unresolved = s.object(
  {
    id: s.string(),
    code: s.enum(["not-found", "conflict", "platform", "blocked", "moved"]),
    reason: s.string(),
    ranges: s.array(s.object({ range: s.string(), by: s.optional(s.string()) })),
    versions: Texts,
  },
  { description: "{reason}" },
);

/** What an install would bring: each release with what it may do, and nothing is installed. */
export const PlanInstall = command("plan", {
  title: "What an install brings",
  description:
    "Tells what installing a fragment would bring: the versions, and the other fragments it needs. Nothing is installed.",
  categories: ["Workspace"],
  tags: ["fragments.read"],
  keywords: ["dependencies", "preview", "install"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { wanted: Wanted, prereleases: Prereleases },
  output: s.object({ releases: s.array(ReleaseSchema), problems: s.array(ProblemSchema) }),
  errors: { unresolved: Unresolved },
});

const Changed = s.object(
  { ids: Texts },
  { description: "The repositories have something else now ({ids}): look at it again" },
);

/** Installs or updates what was shown, all of it or nothing. */
export const InstallFragments = command("install", {
  title: "Install fragments",
  categories: ["Workspace"],
  tags: ["fragments.manage"],
  access: "admin",
  input: {
    wanted: Wanted,
    prereleases: Prereleases,
    approved: s.array(
      s.object({ id: Id, version: Version, manifest: s.string({ maxLength: 64 }) }),
      {
        maxItems: 1_000,
        description: "Every release the plan gave, as the owner saw it",
      },
    ),
  },
  output: s.object({ installed: Texts }),
  errors: { unresolved: Unresolved, changed: Changed, refused: Refused },
});

export const RemoveFragment = command("remove", {
  title: "Remove a fragment",
  categories: ["Workspace"],
  tags: ["fragments.manage"],
  access: "admin",
  input: {
    id: Id,
    deleteData: s.optional(s.boolean({ description: "Its data too; kept by default" })),
    confirm: s.optional(s.boolean({ description: "Ask on the page first (the default)" })),
  },
  output: s.object({ removed: s.boolean({ description: "False when the person said no" }) }),
  errors: { refused: Refused },
});

/** Goes back to the version before the last update. */
export const RollBack = command("rollback", {
  title: "Go back to the previous version",
  categories: ["Workspace"],
  tags: ["fragments.manage"],
  access: "admin",
  input: { id: Id },
  output: s.object({ version: s.string() }),
  errors: { refused: Refused },
});

export const BlockFragment = command("block", {
  title: "Block a fragment",
  categories: ["Workspace"],
  tags: ["fragments.manage"],
  access: "admin",
  input: {
    id: Id,
    blocked: s.optional(s.boolean({ description: "False lets it be installed again" })),
  },
  output: s.object({ blocked: Texts }),
  errors: { refused: Refused },
});

const ProposalSchema = s.object({
  id: s.string(),
  change: s.enum(["install", "remove"]),
  range: s.optional(s.string()),
  build: s.optional(s.string({ description: "The repository of builds it comes from" })),
  reason: s.string(),
  by: s.string(),
  at: s.number({ description: "When (ms since the epoch)" }),
});
export type Proposal = Infer<typeof ProposalSchema>;

/** Asks the owner to install, update or remove a fragment. */
export const ProposeFragment = command("propose", {
  title: "Propose a fragment",
  description:
    "Asks the owner to install or remove a fragment, with the reason: they decide in the Fragments view.",
  categories: ["Workspace"],
  tags: ["fragments.write"],
  keywords: ["install", "remove", "request", "suggest"],
  access: "write",
  expose: ["agent", "mcp"],
  input: {
    id: Id,
    change: s.optional(
      s.enum(["install", "remove"], { description: "install, also for an update" }),
    ),
    range: s.optional(s.string({ maxLength: 200, description: "The versions that will do" })),
    build: Build,
    reason: s.string({ pattern: /\S/, maxLength: 1_000, description: "Why, for the owner" }),
  },
  output: s.object({ proposals: s.array(ProposalSchema) }),
});

export const ListProposals = command("proposals", {
  title: "Proposed fragments",
  description: "Lists the fragments proposed to the owner that wait for a decision.",
  categories: ["Workspace"],
  tags: ["fragments.read"],
  keywords: ["pending", "requests"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ proposals: s.array(ProposalSchema) }),
});

export const DismissProposal = command("dismiss", {
  title: "Dismiss a proposal",
  categories: ["Workspace"],
  tags: ["fragments.manage"],
  access: "admin",
  input: { id: Id },
  output: s.object({ proposals: s.array(ProposalSchema) }),
});

const Folder = (description: string) => s.string({ pattern: /^resource:\/\/\S.*$/, description });

/** Copies a stable version from one folder of repositories to another, as it is. */
export const PublishRelease = command("publish", {
  title: "Publish a version to a folder",
  categories: ["Workspace"],
  tags: ["fragments.share"],
  input: {
    from: Folder("The folder it is in: a project's repository of builds, or any with releases"),
    to: Folder("The folder it goes to: a git repository, or a folder of them (its <id>.git)"),
    id: s.optional(Id),
    version: s.optional(Version),
  },
  output: s.object({ id: s.string(), version: s.string(), commit: s.string() }),
  errors: { refused: Refused },
});

/** Opens the caller's Fragments view. */
export const ShowFragments = command("show", {
  title: "Fragments",
  keywords: ["feature", "install", "extension", "plugin", "add-on"],
  categories: ["Workspace"],
  tags: ["fragments"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
});

/** The fragments, the repositories or the proposals changed. */
export const FragmentsChanged = change<Record<string, never>>("fragments-changed");

/** A member's Fragments view (`params.user`). */
export const FRAGMENTS_TYPE = key("fragments");
export const fragmentsView = (user: string) => `fragments-${encodeURIComponent(user)}`;

// ---- builds ---------------------------------------------------------------------------------------

/** The folder of a project that is the git repository of its builds: hidden, as `.git` is, and left
 * out of the sources' own repository, of a search and of a synchronization. */
export const BUILDS_FOLDER = ".git-dist";

/** A repository of builds: its folder's URI, and its files. */
export interface BuildsPlace {
  uri: string;
  files: FilesApi;
}

/** What a builder of fragments writes with, straight into git: what it builds has a repository of
 * its own, and no copy beside it. */
export interface FragmentBuildsApi {
  /** Keeps a built file, before the build is whole; its name for `read` and `commit`. */
  write(place: BuildsPlace, text: string): Promise<string>;
  /** Undefined when the repository lost it. */
  read(place: BuildsPlace, name: string): Promise<string | undefined>;
  /** Commits a whole build on a branch of its own: `files` by name, each as `write` named it, and
   * the text of `fragment.json`. The builds before it go, but for those that run here. Where the
   * owner runs this repository's development builds, it replaces the one that runs; `refused` says
   * why it could not. */
  commit(
    place: BuildsPlace,
    build: { files: Record<string, string>; manifest: string },
  ): Promise<{ commit: string; refused?: string }>;
  /** The newest development build. */
  newest(place: BuildsPlace): Promise<{ id: string; version: string; commit: string } | undefined>;
  /** Makes the newest build a stable version, tagged `<id>@<version>` and kept for good; its
   * manifest names the commit of its sources. */
  release(
    place: BuildsPlace,
    source: { repository: string; commit: string },
    by: string,
  ): Promise<{ id: string; version: string; commit: string }>;
}
/** How a person starts a fragment of their own here: the command that makes one, given by whoever
 * builds fragments in this application. The Fragments view offers it. */
export interface FragmentStartApi {
  command: string;
}
export const FragmentStart = adapter<FragmentStartApi>("start");

export const FragmentBuilds = adapter<FragmentBuildsApi>("builds");
