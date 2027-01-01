// The deployments' public contract (statewalker/statewalker-root#1164): a release of a project, its
// built pages, its Worker and its scripts, runs apart from the project it was made in, in a read-only folder of
// its own (`resource://deployed/<name>`) with data, variables, a grant and schedules of its own.

import { PUBLIC_NAME } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { ASK_FIRST } from "@statewalker/fragment.assistant/api";

export const ID = "org.statewalker.deploy";
const { adapter, change, command, key } = declare(ID);

/** The releases kept of a deployment, besides the one in use and the stable ones. */
export const KEPT_RELEASES = 10;
/** The most a release holds. */
export const MAX_FILES = 10_000;
export const MAX_BYTES = 200_000_000;

const ReleaseSchema = s.object({
  id: s.string({ description: "Its number: 1 for the first" }),
  /** When it was made (ms). */
  at: s.number(),
  by: s.optional(s.string()),
  /** The git commit whose files it was made from, when nothing else was changed. */
  commit: s.optional(s.string()),
  /** Else, in a git project: the last commit, and how many files were changed since. */
  since: s.optional(s.object({ commit: s.string(), changed: s.number() })),
  /** Made from committed sources to be kept: it is never cleaned up. */
  stable: s.boolean(),
  files: s.number(),
  bytes: s.number(),
});
export type Release = Infer<typeof ReleaseSchema>;

/** Who has its public address, without an account: everyone, whoever has its secret link, or nobody. */
export const VISITORS = ["everyone", "link", "nobody"] as const;
export type Visitors = (typeof VISITORS)[number];
const visitors = s.enum([...VISITORS], {
  description: "Who may open it without an account: everyone, who has its secret link, or nobody",
});

const DeploymentSchema = s.object({
  name: s.string(),
  /** Its folder: a project of its own for the scripts' commands and views, and for the preview. */
  uri: s.string(),
  /** The project it is deployed from. */
  project: s.string(),
  /** The release in use. */
  release: s.string(),
  /** The newest first. */
  releases: s.array(ReleaseSchema),
  /** Its public address, once it was given one. */
  address: s.optional(s.object({ url: s.string(), visitors })),
});
export type Deployment = Infer<typeof DeploymentSchema>;

const NAME = "^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$";
const deployment = s.string({
  minLength: 1,
  description: "A deployment's name or its folder's URI",
});
const noDeployment = s.object(
  { deployment: s.string() },
  { description: 'No deployment "{deployment}"' },
);
const surface = s.object({ surfaceId: s.string({ description: "The view's id" }) });

/** Builds the project, then puts what it built in use as a new release. An agent's call asks the
 * person first (`ASK_FIRST`), as does one that goes back. */
export const Deploy = command("deploy", {
  title: "Deploy Project",
  description:
    "Runs a project's pages, Worker and scripts apart from it, as a new release. Changing the project afterwards changes nothing there.",
  categories: ["Development"],
  tags: ["deploy.share", ASK_FIRST],
  expose: ["agent", "mcp"],
  input: {
    project: s.optional(
      s.string({ description: "Its name or folder's URI; by default the one you work in" }),
    ),
    name: s.optional(
      s.string({
        pattern: NAME,
        description:
          "The deployment's: small letters, digits and -; by default the project's own. One that is there gets a new release",
      }),
    ),
    stable: s.optional(
      s.boolean({ description: "Kept until removed; every source must be committed in git" }),
    ),
  },
  output: s.object({
    surfaceId: s.string({ description: "The Deployments view's id" }),
    deployment: DeploymentSchema,
  }),
  errors: {
    "not-found": s.object({ project: s.string() }, { description: 'No project "{project}"' }),
    "not-built": s.object(
      { project: s.string(), builders: s.string() },
      {
        description:
          "{project} was not deployed: what it is built with failed ({builders}). The Problems view says why",
      },
    ),
    nothing: s.object(
      {},
      { description: "The project has no built page, no Worker and no script" },
    ),
    uncommitted: s.object(
      {},
      { description: "A stable release needs every source committed in git" },
    ),
    hidden: s.object(
      { project: s.string(), deployment: s.string() },
      {
        description:
          "{project} is hidden from someone who would see the deployment: an administrator first hides {deployment} from them too",
      },
    ),
    "too-large": s.object({}, { description: "A release has at most 10,000 files and 200 MB" }),
    taken: s.object(
      { name: s.string(), project: s.string() },
      { description: '"{name}" is deployed from another project, {project}: give another name' },
    ),
  },
});

export const ListDeployments = command("list", {
  title: "List Deployments",
  description: "Lists the deployed projects, with their releases and the one in use.",
  categories: ["Development"],
  tags: ["deploy.read"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({ deployments: s.array(DeploymentSchema) }),
});

/** Goes back to an earlier release, or forward again: the data, the variables and the grant stay. */
export const UseRelease = command("use-release", {
  title: "Put a Release in Use",
  description: "Puts another release of a deployment in use; its data stays as it is.",
  categories: ["Development"],
  tags: ["deploy.share", ASK_FIRST],
  expose: ["agent", "mcp"],
  input: { deployment, release: s.string({ minLength: 1, description: "The release's number" }) },
  output: DeploymentSchema,
  errors: {
    "no-deployment": noDeployment,
    "no-release": s.object({ release: s.string() }, { description: 'No release "{release}"' }),
  },
});

const kept = {
  releases: s.number(),
  tables: s.number(),
  blobs: s.number(),
  /** The Durable Objects of its Worker. */
  objects: s.number(),
  variables: s.number(),
  sources: s.number(),
  schedules: s.number(),
};
const ErasedSchema = s.object(kept, { description: "What it kept" });
export type Erased = Infer<typeof ErasedSchema>;

/** Ends a deployment and erases all it keeps, after a dialog that says what that is. */
export const RemoveDeployment = command("remove", {
  title: "Remove a Deployment",
  description:
    "Ends a deployment and erases its releases, its data, its variables and secrets, after asking.",
  categories: ["Development"],
  tags: ["deploy.manage"],
  access: "admin",
  input: {
    deployment,
    confirm: s.optional(s.boolean({ description: "false: without the dialog" })),
  },
  output: s.object({
    removed: s.boolean(),
    erased: ErasedSchema,
  }),
  errors: { "no-deployment": noDeployment },
});

/** Gives a deployment a public address, a host name of its own that stays, and says who may open it
 * there without an account. A new one is open to nobody (statewalker-root#1166). */
export const SetVisitors = command("visitors", {
  title: "Open a Deployment to Visitors",
  description:
    "Says who may open a deployment at its public address without an account; asks when `visitors` is absent.",
  categories: ["Development"],
  tags: ["deploy.share"],
  access: "admin",
  input: {
    deployment,
    visitors: s.optional(visitors),
    address: s.optional(
      s.string({
        pattern: PUBLIC_NAME,
        description:
          "The first part of its address, for good; by default the deployment's name, longer where that is taken",
      }),
    ),
    newLink: s.optional(
      s.boolean({ description: "Makes another secret link: the one before opens nothing more" }),
    ),
  },
  output: s.object({
    /** Absent when it never had an address. */
    url: s.optional(s.string()),
    visitors,
    /** The address with its secret, for `link`. */
    link: s.optional(s.string()),
  }),
  errors: {
    "no-deployment": noDeployment,
    "no-addresses": s.object({}, { description: "This host has no public addresses" }),
    "address-taken": s.object(
      { address: s.string() },
      { description: 'The address "{address}" is taken: give another' },
    ),
    "has-address": s.object(
      { url: s.string() },
      { description: "Its address is {url}, and stays" },
    ),
  },
});

export const OpenDeployment = command("open", {
  title: "Open a Deployment",
  categories: ["Development"],
  tags: ["deploy"],
  access: "read",
  input: { deployment },
  output: surface,
  errors: {
    "no-deployment": noDeployment,
    "no-preview": s.object({}, { description: "This application shows no pages" }),
  },
});

/** Writes a deployment as a folder that runs with no platform: a Worker, its Durable Object, its
 * pages (statewalker-root#1167). */
export const ExportDeployment = command("export", {
  title: "Export a Deployment",
  description:
    "Writes the release in use as a folder that wrangler and CellB start: a Worker, its Durable Objects and its pages.",
  categories: ["Development"],
  tags: ["deploy.write"],
  access: "admin",
  input: {
    deployment,
    to: s.optional(
      s.string({
        minLength: 1,
        description: "The URI of a folder that is empty or not there yet; asked for when absent",
      }),
    ),
    data: s.optional(
      s.boolean({
        description:
          "With what its scripts keep: the tables and the blobs; what the Durable Objects of its Worker keep never comes along",
      }),
    ),
  },
  output: s.object({
    /** Absent when the person cancelled. */
    uri: s.optional(s.string()),
    files: s.number(),
    /** The secrets to set for it, by name. */
    secrets: s.array(s.string()),
    /** What its scripts miss there: commands of the platform, sources that are its folders; "scripts" when a Worker
     * goes without them. */
    without: s.array(s.string()),
  }),
  errors: {
    "no-deployment": noDeployment,
    "bad-folder": s.object({ to: s.string() }, { description: 'No folder can be made at "{to}"' }),
    "not-empty": s.object({ to: s.string() }, { description: '"{to}" is not empty' }),
  },
});

export const DEPLOYMENTS_TYPE = key("deployments");
export const DEPLOYMENTS_VIEW_PREFIX = "deployments-";
/** A member's view of the deployments they see. */
export const deploymentsView = (user: string) =>
  `${DEPLOYMENTS_VIEW_PREFIX}${user ? encodeURIComponent(user) : "-"}`;
export const ShowDeployments = command("show", {
  title: "Deployments",
  categories: ["Development"],
  tags: ["deploy", "development"],
  access: "read",
  input: {},
  output: surface,
});

/** A deployment was made, has another release in use, or is gone. */
export const DeploymentsChanged = change<{ deployment: string }>("changed");
/** An import brought the files of a deployment. */
export const DeploymentImported = change<{ deployment: string }>("imported");

/** The deployments of the workspace, as the runtime knows them. */
export interface DeploymentsApi {
  list(options?: { caller?: string }): Promise<Deployment[]>;
}
export const Deployments = adapter<DeploymentsApi>("deployments");
