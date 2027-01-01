// The git fragment's server half (its instance), its package's `./server` entry, built and loaded
// apart from the runtime half: git's work, on webrun-vcs, over the project's files the runtime
// half lends for one call (./repositories.ts). It stores the checkpoints: one hidden repository
// per project in the instance's own `sqlite` FilesApi, so they never touch a project's files or
// its `.git` (statewalker-root#858).

import {
  CommandFailure,
  defineServer,
  type ServerContext,
  type ServerOf,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { s } from "@statewalker/core.sdk/schema";
import { type Bundled, bundling } from "./bundle-work.js";
import { checkpoints } from "./checkpoint-work.js";
import {
  type Ask,
  type Done,
  type Failure,
  type GitWorkApi,
  type Lent,
  PART,
  withoutHints,
} from "./halves.js";
import { HISTORIES, historiesOf, type KeptAt, moveHistories, withHistory } from "./kept.js";
import { lentFiles } from "./lent-files.js";
import { listedOnce } from "./listing.js";
import { openRepository } from "./repo.js";
import { type Served, serving } from "./serve-work.js";
import { transportsOf } from "./transports.js";
import { making, operations, type Repo, Wrote } from "./work.js";

/** The instance's storage of the checkpoints: one hidden repository per project, by its URI. */
export const STORAGE = { backend: "sqlite", root: "checkpoints" } as const;

/** What the host's file system said without the call and its own paths: "EACCES: permission denied",
 * of "EACCES: permission denied, mkdir '/srv/…'". */
const withoutPaths = (message: string) =>
  message.replace(/\b(E[A-Z0-9]{3,}: [^,'"]+), [a-z]+ ['"][\s\S]*$/, "$1");

/** Why an operation failed, as data. A bug (a `TypeError`, …) is none: it is thrown. */
function failureOf(e: unknown): Failure {
  const bug =
    e instanceof TypeError ||
    e instanceof ReferenceError ||
    e instanceof RangeError ||
    e instanceof SyntaxError;
  if (!(e instanceof Error) || bug) throw e;
  if (e instanceof AuthError) return { kind: "auth", status: e.status, message: e.message };
  if (e instanceof CommandFailure) return { kind: "declared", command: e.command, ...e.toJSON() };
  return { kind: "refused", reason: withoutPaths(withoutHints(e.message)) };
}

type Work<On> = (on: On, input: object, more?: unknown) => Promise<Done<unknown>>;
const own = <On>(all: object, name: string) =>
  Object.hasOwn(all, name) ? (all as Record<string, Work<On>>)[name] : undefined;

const state = {
  /** When the versions open as folders were last read, by their mounts' names. */
  used: s.record(s.number(), { default: {} }),
};
/** How long a version's last use is kept (ms). */
const KEPT = 7 * 24 * 60 * 60 * 1000;
type Context = ServerContext<typeof state>;

const methods = {
  async run(
    { ask: askRuntime, files: storages }: Context,
    operation: string,
    lent: Lent,
    input: object,
  ) {
    const { project, root } = lent;
    const ask: Ask = (op, ...args) => askRuntime(op, [lent.token, ...args]);
    let files = lentFiles(ask);
    try {
      if (lent.keeps) files = await withHistory(files, await storages(HISTORIES), lent.keeps);
      const make = own<typeof files>(making, operation);
      if (make) {
        const options = { transports: transportsOf(lent.mesh, ask) };
        return await make(files, input, { project, options });
      }
      const give = async (part: Uint8Array) => {
        for (let at = 0; at < part.length; at += PART) await ask("part", part.slice(at, at + PART));
      };
      const onCheckpoints = own<Parameters<typeof checkpoints.takeCheckpoint>[0]>(
        checkpoints,
        operation,
      );
      if (onCheckpoints) {
        return await onCheckpoints(
          {
            files: listedOnce(files),
            project,
            root,
            storage: await storages(STORAGE),
            give,
          },
          input,
        );
      }
      const serve = own<Served>(serving, operation);
      if (serve) {
        const open = () => openRepository(listedOnce(files), project);
        return await serve({ files, project, open, ask, give }, input);
      }
      const bundle = own<Bundled>(bundling, operation);
      if (bundle) return await bundle({ files: listedOnce(files), project, ask, give }, input);
      const work = own<Repo>(operations, operation);
      if (!work) throw new TypeError(`No such operation: ${operation}`);
      const listed = listedOnce(files);
      const git = await openRepository(listed, project, {
        transports: transportsOf(lent.mesh, ask),
      });
      try {
        return await work({ git, files: listed, project, give }, input);
      } finally {
        await git.close?.();
      }
    } catch (e) {
      if (e instanceof Wrote) return { failure: failureOf(e.why), changed: e.changed };
      return { failure: failureOf(e) };
    }
  },
  async used({ state }: Context, mount: string, at: number) {
    // (one not read for that long is closed)
    const kept = Object.entries(state.get("used")).filter(([, t]) => at - t < KEPT);
    state.put("used", { ...Object.fromEntries(kept), [mount]: at });
  },
  async histories({ files }: Context, storage: string) {
    return historiesOf(await files(HISTORIES), storage);
  },
  async historiesMoved({ files }: Context, from: KeptAt, to: KeptAt) {
    await moveHistories(await files(HISTORIES), from, to);
  },
  async usedAt({ state }: Context) {
    return state.get("used");
  },
} satisfies ServerOf<GitWorkApi, typeof state>;

export const server = defineServer(methods, { state });
