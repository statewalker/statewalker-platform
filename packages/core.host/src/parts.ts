// What an app runtime is made of, and whether a host can take it (statewalker/statewalker-root#1221):
// the two questions a move between hosts asks before anything is stopped. The source's runtime
// answers `parts`: its own object, each instance its fragments ever used, keyed ones too, and the
// Workflow instances they started, by the ids the host knows them by. The target answers `canTake`
// for that list: yes, or every reason why not.
//
// A host's own storages of objects have no list by application, and none of an engine's Workflow
// instances: everything here is what the runtime and its instances recorded themselves.

import type { Catalog } from "@statewalker/core.sdk";
import { compareReleases } from "@statewalker/core.sdk/archive";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";

/** What an instance of a fragment answers of itself (`FragmentCell.instanceParts`). */
export interface InstanceParts {
  keys: string[];
  workflows: { workflow: string; id: string; loaded: boolean }[];
  bytes: number;
}

/** What an app runtime is made of (`parts`): plain data another host can be sent. */
export interface RuntimeParts {
  id: string;
  owner: string;
  application: { id: string; version: string };
  /** The fragments it runs, with the version of those that name one; `archive`: the one it runs
   * from the host's archive store. */
  fragments: { id: string; version?: string; archive?: string }[];
  /** The storages its files are in, by mount; `profile`: a mount of its owner's profile, which
   * stays on its host. */
  storages: { name: string; backend: string; profile?: true }[];
  /** The Durable Objects that hold it, by kind and name. */
  objects: { kind: "runtime" | "fragment"; name: string }[];
  /** The Workflow instances its fragments started, by the host's Workflow name and instance id. One
   * may have gone since: its start failed, or its engine dropped it. */
  workflows: { workflow: string; instance: string }[];
  /** Fragments that keep data in Durable Object classes of their own (`bindings.objects`), whose
   * objects the platform can't name. */
  unlisted: { fragment: string; objects: string[] }[];
  /** The size of its objects' databases, at least: 0 where the host doesn't say. */
  bytes: number;
}

/** Why a host can't take an application. */
export interface TakeReason {
  /** `permission`: this person may not bring it; `address`: there is one at this address already;
   * `version`: the application, a fragment or an archive is missing or older; `storage`: files
   * that stay where they are; `objects`: data the platform can't list; `room`: not enough space. */
  kind: "permission" | "address" | "version" | "storage" | "objects" | "room";
  /** What it is about: a fragment's id, a mount's name. */
  subject?: string;
  message: string;
  /** The application can go all the same, without this part. */
  optional?: true;
}

export interface TakeAnswer {
  ok: boolean;
  /** The bytes this person may still bring, where the host sets a limit. */
  left?: number;
  reasons: TakeReason[];
}

/** The runtime object a host asks `canTake` of, for the address `name`: one of the same owner's
 * that is never an application. The object at `name` itself must not be asked: that alone would
 * create it, and a host takes no object it already has. */
export const arrivalsOf = (name: string): string => `${name.split("/")[0]}/~arrivals`;

/** Backends whose files are on the machine, or in the browser, that holds them. */
const MACHINE = new Set(["node", "opfs", "local"]);
const ofMachine = (backend: string) => MACHINE.has(backend) || backend.startsWith("page-");

/** Whether the host's policy (`AUTH_ARRIVALS`) lets `user` bring applications: "1" everybody who
 * is signed in, else the names it lists. Unset, nobody. */
export const takesFrom = (policy: string | undefined, user: string): boolean =>
  policy === "1" || (policy ?? "").split(/[\s,]+/).includes(user);

/** What the target knows of itself and of the person the runtime comes with. */
export interface TakingHost {
  /** The runtimes there that the owner can reach, and those under the address's team. */
  runtimes: readonly string[];
  /** The mounts of the owner's profile there. */
  mounts: ReadonlySet<string>;
  /** The archives of `parts.fragments` its store holds, `<id>@<hash>`. */
  archives: ReadonlySet<string>;
  catalog: Catalog;
  backends: ReadonlySet<string>;
  /** Free space in bytes; undefined where the host can't tell. */
  room: number | undefined;
}

/** Every reason why `host` can't take the runtime `parts`; none when it can. */
export function reasonsNot(parts: RuntimeParts, host: TakingHost): TakeReason[] {
  const out: TakeReason[] = [];
  const { catalog } = host;
  if (host.runtimes.includes(parts.id))
    out.push({ kind: "address", message: `An application is at ${parts.id} already` });
  /** What runs there is no older than what wrote the data: newer code reads older data, as after
   * an update of the host; the reverse is not so. */
  const version = (
    what: string,
    id: string,
    needed: string | undefined,
    there: { version?: string } | undefined,
  ) => {
    if (!there)
      out.push({ kind: "version", subject: id, message: `${what} ${id} is missing there` });
    else if (needed && there.version && compareReleases(there.version, needed) < 0)
      out.push({
        kind: "version",
        subject: id,
        message: `${what} ${id} is ${there.version} there, older than ${needed}`,
      });
  };
  const { application } = parts;
  version(
    "The application",
    application.id,
    application.version,
    catalog.applications.get(application.id),
  );
  for (const f of parts.fragments)
    if (f.archive === undefined)
      version("The fragment", f.id, f.version, catalog.fragments.get(f.id));
    else if (!host.archives.has(`${f.id}@${f.archive}`))
      out.push({
        kind: "version",
        subject: f.id,
        message: `The fragment ${f.id} ${f.version ?? ""} is not in the store there`,
      });
  for (const s of parts.storages) {
    const storage = (message: string) =>
      out.push({ kind: "storage", subject: s.name, message, optional: true });
    if (s.profile && !host.mounts.has(s.name))
      storage(`"${s.name}" is a folder of your own that you don't have there`);
    else if (s.profile) continue;
    else if (ofMachine(s.backend))
      storage(`The files of "${s.name}" are on the computer the application is on now`);
    else if (!host.backends.has(s.backend))
      storage(`"${s.name}" is a storage of a kind that can't be opened there (${s.backend})`);
  }
  for (const { fragment } of parts.unlisted)
    out.push({
      kind: "objects",
      subject: fragment,
      message: `${fragment} keeps data that can't be moved yet`,
      optional: true,
    });
  if (host.room !== undefined && parts.bytes > host.room)
    out.push({
      kind: "room",
      message: `It needs ${megabytes(parts.bytes)} and ${megabytes(host.room)} are free there`,
    });
  return out;
}

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** `given` as `parts` answered it on another host, or undefined when it is something else. */
export function checkedParts(given: unknown): RuntimeParts | undefined {
  const p = given as Partial<RuntimeParts> | undefined;
  const list = (v: unknown, ...keys: string[]) =>
    Array.isArray(v) &&
    v.every((x) => x && keys.every((k) => typeof (x as Record<string, unknown>)[k] === "string"));
  return p &&
    typeof p.id === "string" &&
    typeof p.owner === "string" &&
    list([p.application], "id", "version") &&
    list(p.fragments, "id") &&
    list(p.storages, "name", "backend") &&
    list(p.unlisted, "fragment") &&
    (p.fragments as { version?: unknown }[]).every((f) =>
      ["string", "undefined"].includes(typeof f.version),
    ) &&
    Number.isFinite(p.bytes)
    ? (p as RuntimeParts)
    : undefined;
}

/** The size of an object's database; 0 where its host doesn't say (`ctx.storage.sql`'s
 * `databaseSize`, which db-sqlite-do's type leaves out). */
export const databaseSize = (storage: DoSqlStorage): number =>
  (storage.sql as { databaseSize?: number }).databaseSize ?? 0;
