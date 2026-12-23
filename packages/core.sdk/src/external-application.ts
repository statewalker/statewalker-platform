// SPIKE (statewalker/statewalker-root#1062, for the ADR of #1040): what a fragment declares about
// the external application it manages, and what its server part gets to manage it. The shape is the
// one proposed in statewalker-root subjects/platform/research/external-applications-as-fragments.md
// (#1049), changed where running EmDash from it showed it wrong or short (marked "#1062"), then
// CamelRun (marked "#1065").
//
// Rule: a Worker's own wrangler configuration stays the one source of its bindings, Durable Object
// classes, migrations, assets, crons and compatibility flags. The declaration says only what that
// file cannot.

export interface ExternalApplication {
  /** Where the code comes from, pinned. */
  source: { repository: string; revision: string; license: string };
  /** The application's Workers, by a name local to this declaration. */
  workers: Readonly<Record<string, ApplicationWorker>>;
  /** The Worker that gets every outside request, its URL and headers unchanged. */
  ingress: string;
  /** The public address it needs: always an origin of its own, served from the root.
   * `subdomains`: it also serves `*.<its host>`. */
  origin: { subdomains?: true };
  /** Pages of the application the workbench shows in a frame. */
  frames?: Readonly<Record<string, ApplicationFrame>>;
  /** A path that answers 2xx when the application is up. */
  health: string;
  /** #1065: how its manager signs in to the application's own API, by a name local to this
   * declaration: `ApplicationControl.fetch(name, …)` adds the header, so the manager uses a
   * credential it never holds. */
  credentials?: Readonly<Record<string, ApplicationCredential>>;
}

export interface ApplicationCredential {
  header: string;
  /** Before the value (`Bearer `). */
  prefix?: string;
  /** A generated secret, or one the application issued to its manager (`keep`). */
  value: { generated: string } | { kept: string };
}

export interface ApplicationFrame {
  path: string;
  sandbox: string;
  /** #1062: the browser features the framed page needs (the frame's `allow`): passkeys are refused
   * in a frame of another origin without it. */
  allow?: string;
  /** `any`: it sends no framing header. `blocked`: the host in front of it names the workbench in
   * `frame-ancestors`, on `path` and what is under it only (#1062), so the application's other pages
   * (an OAuth consent) keep their defence. */
  ancestors: "any" | "blocked";
}

export interface ApplicationWorker {
  /** Its BUILT wrangler configuration, relative to the application's folder (#1062: a build adds
   * bindings its sources' configuration does not have). */
  config: string;
  /** #1065: its built entry, relative to the application's folder, when the configuration names its
   * sources' (an application may ship its bundle beside a configuration for `wrangler dev`). */
  main?: string;
  /** Values for its `vars` and secrets. A name left out keeps the configuration's own value. */
  values?: Readonly<Record<string, ApplicationValue>>;
  /** What it runs without, and what is lost: a binding, or a compatibility flag (#1065). */
  optional?: Readonly<Record<string, string>>;
}

/** Where a value comes from. Never the value of a secret itself. */
export type ApplicationValue =
  /** Fixed by the fragment's author. */
  | string
  /** A secret the owner gives; `optional`: what is lost without it. */
  | { secret: string; optional?: string }
  /** A random secret the host makes once and keeps: `bytes` (32) of them, base64url, after
   * `prefix` (#1062: an application may check its key's form, as EmDash's `emdash_enc_v1_`). */
  | { generated: string; bytes?: number; prefix?: string }
  /** #1065: a signing key the host makes once and keeps: an Ed25519 private key, as a JWK's
   * JSON, its `kid` the key's thumbprint (RFC 7638). */
  | { generated: string; as: "ed25519-jwk" }
  /** The application's public address, or a path under it. */
  | { origin: "url" | "host"; path?: string };

/** What the host says of an application: never a secret's value. */
export interface ApplicationStatus {
  state: "stopped" | "starting" | "running" | "failed";
  /** Its own origin, known before it ever starts. */
  origin: string;
  frames: Record<string, { url: string; sandbox: string; allow: string }>;
  /** The owner's secrets it takes, whether each is given, and what is lost without it. */
  secrets: { name: string; given: boolean; optional?: string }[];
  /** Why it failed. */
  error?: string;
}

/** The application of one fragment in one app runtime, as its server part manages it
 * (`ServerContext.application`). */
export interface ApplicationControl {
  status(): Promise<ApplicationStatus>;
  /** Starts it, and keeps it started across the host's restarts; settles once it is healthy or
   * failed. */
  start(): Promise<ApplicationStatus>;
  stop(): Promise<ApplicationStatus>;
  /** Gives (or takes back, `null`) one of the owner's secrets. Write only: nothing reads it back.
   * Used from the next start. */
  secret(name: string, value: string | null): Promise<ApplicationStatus>;
  /** #1065: keeps a credential the application issued to its manager (declared `{ kept: name }`),
   * or drops it (`null`). Write only, as `secret`; `has` says whether one is kept. */
  keep(name: string, value: string | null): Promise<void>;
  has(name: string): Promise<boolean>;
  /** #1065: a request to the running application, signed in with a declared credential. */
  fetch(credential: string, path: string, init?: ApplicationRequest): Promise<Response>;
  /** Its last log lines. */
  log(): Promise<string[]>;
}

/** The host's applications: one per app runtime and fragment. */
export interface ApplicationHost {
  of(appRuntime: string, fragmentId: string): ApplicationControl | undefined;
}

export interface ApplicationRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}
