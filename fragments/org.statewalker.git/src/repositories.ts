// The runtime half's bridge to its server part, which does git's work
// (statewalker/statewalker-root#1119). This half decides what the caller may do, queues the
// project's operations, and lends the server part the project's files (and the mesh, for a push or
// a pull) under a random token, for the time of one operation:
//
//   command -> `withRepo` (access, queue) -> `perform` --RPC--> server part (./work.ts)
//                          the project's files <- `answerLent` <--`ctx.ask`--'

import {
  Access,
  adapter,
  CommandFailure,
  type CommandScope,
  childUri,
  declare,
  fail,
  isStorageError,
  type ServerOf,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import { GetStatus, type GitMeshApi, ID } from "./api.js";
import {
  type Failure,
  type GitWorkApi,
  type Input,
  type Operation,
  PART,
  type Value,
} from "./halves.js";
import { keptAt } from "./kept-at.js";
import { bytesOf } from "./lent-files.js";
import { lendMesh } from "./mesh.js";
import {
  accessOf,
  assertWholeWritable,
  type GitProject,
  projectNamed,
  projectOf,
  serial,
  tellWritten,
} from "./project.js";

/** The fragment's own way to its server part. It acts as the runtime, whoever calls: the caller's
 * access is decided before. Internal: no other fragment requires it. */
export interface GitWork extends GitWorkApi {
  /** Whether a checkpoint is taken before each agent run (the setting `checkpoints`). */
  checkpoints(): Promise<boolean>;
}
const GitWork = declare(ID).adapter<GitWork>("work");

export const gitWork = () =>
  adapter<GitWork, ServerOf<GitWorkApi>, { checkpoints: boolean }>(GitWork, (f) => {
    const { server } = f.asRuntime();
    return {
      run: (operation, lent, input) => server.run(operation, lent, input),
      used: (mount, at) => server.used(mount, at),
      usedAt: () => server.usedAt(),
      histories: (storage) => server.histories(storage),
      historiesMoved: (from, to) => server.historiesMoved(from, to),
      checkpoints: async () => (await f.setting("checkpoints")) !== false,
    };
  });

export const gitOf = (workspace: Workspace): GitWork => workspace.requireFor(GitWork, undefined);

/** What an operation may need beside the project's files. */
export interface Lending {
  mesh?: GitMeshApi;
  /** Hears the bytes of a file, in parts. */
  take?: (part: Uint8Array) => void | Promise<void>;
  /** A bundle's bytes from `start`, none after its end. */
  bundle?: (start: number, length: number) => Promise<Uint8Array>;
  /** The body of a peer's request. */
  body?: Uint8Array;
  /** Whether a push may not write `path`. */
  refuses?: (path: string) => boolean;
}

interface Loan extends Lending {
  files: FilesRpcServer;
  /** The same, for a small file whole in one call (./lent-files.ts). */
  fs: FilesApi;
  peers?: ReturnType<typeof lendMesh>;
  /** The refusals and declared errors met while answering, which lose their class on the way. */
  met: Error[];
}
const loans = new Map<string, Loan>();

/** The runtime half's answer (`answer` of `defineFragment`) to what the server part asks. */
export async function answerLent(op: string, args: unknown[]): Promise<unknown> {
  const [token, ...its] = args;
  const loan = loans.get(String(token));
  if (!loan) throw new Error("Nothing is lent");
  try {
    if (op === "files") {
      const [method, values] = its as [keyof FilesRpc, unknown[]];
      return await (loan.files[method] as (...a: unknown[]) => Promise<unknown>)(...values);
    }
    if (op === "read")
      return await bytesOf(loan.fs, String(its[0]), Number(its[1]), Number(its[2]));
    if (op === "write") return await loan.fs.write(String(its[0]), its[1] as Uint8Array[]);
    if (op === "part") return await loan.take?.(its[0] as Uint8Array);
    if (op === "bundle") return await loan.bundle?.(Number(its[0]), Number(its[1]));
    if (op === "body") return loan.body?.slice(Number(its[0]), Number(its[0]) + PART);
    // the first path a push may not write; without a rule lent, none may be
    if (op === "refused") return (its[0] as string[]).find(loan.refuses ?? (() => true));
    if (!loan.peers) throw new Error("No mesh is lent");
    return await loan.peers.answer(op, its);
  } catch (e) {
    if (e instanceof AuthError || e instanceof CommandFailure || isStorageError(e))
      loan.met.push(e);
    throw e;
  }
}

/** What git refused (a branch that exists, a conflict, an unknown ref), in its words. */
export class Refused extends Error {}

/** The error a failure stands for. */
function errorOf(failure: Failure, met: Error[]): Error {
  if (failure.kind === "auth") return new AuthError(failure.status, failure.message);
  if (failure.kind === "declared") return new CommandFailure(failure.command, failure);
  const { reason } = failure;
  return met.find((e) => reason.includes(e.message)) ?? new Refused(reason);
}

/** Who wrote `uri`, for those that are told of its change: the member the project is worked on for. */
function noteWriter({ workspace, caller }: GitProject, uri: string) {
  if (!caller) return;
  try {
    workspace.require(Access).assert(uri, "write", { caller });
  } catch (e) {
    // whether they might was decided before
    if (!(e instanceof AuthError)) throw e;
  }
}

/** Has the server part do `operation` in `project`: what may be done was decided before. */
export async function perform<O extends Operation>(
  project: GitProject,
  operation: O,
  input: Input<O>,
  lending: Lending = {},
): Promise<Value<O>> {
  const { workspace, root } = project;
  const { mesh } = lending;
  const token = crypto.randomUUID();
  const keeps = keptAt(workspace, root);
  const loan: Loan = {
    ...lending,
    files: newFilesRpcServer({ fs: project.files }),
    fs: project.files,
    ...(mesh ? { peers: lendMesh(mesh) } : {}),
    met: [],
  };
  loans.set(token, loan);
  try {
    const outcome = await gitOf(workspace).run(
      operation,
      {
        token,
        project: project.name,
        root,
        ...(keeps ? { keeps } : {}),
        ...(mesh ? { mesh: { token: mesh.token !== undefined } } : {}),
      },
      input as object,
    );
    // the working tree changed: its resources' views recompute
    for (const path of outcome.changed ?? []) {
      const uri = childUri(root, path.replace(/^\/+/, ""));
      noteWriter(project, uri);
      workspace.changed(uri);
    }
    if ("failure" in outcome) throw errorOf(outcome.failure, loan.met);
    return outcome.value as Value<O>;
  } finally {
    loans.delete(token);
    await Promise.all([loan.files.close(), loan.peers?.close()]);
  }
}

/** What git refused in `project`, as the declared error `refused`; another error as it is. */
export const refusedIn =
  (project: GitProject) =>
  (e: unknown): never => {
    if (!(e instanceof Refused)) throw e;
    return fail(GetStatus, "refused", {
      project: project.name,
      reason: e.message,
    });
  };

/** A project's repository, as the caller may use it. */
export interface Repository {
  run<O extends Operation>(operation: O, input: Input<O>, lending?: Lending): Promise<Value<O>>;
  /** What the caller sees; `tells` for the entries of git's status (`accessOf`). */
  visible(path: string): boolean;
  tells(path: string): Promise<boolean>;
}

/**
 * Runs `fn` on `name`'s repository for the scope's caller: `read` checks `.git` may be read;
 * `write` that it may be written; `tree` (a change to the working tree or the index) that, and
 * that every entry of the project may be written. What git refuses is the declared error `refused`.
 */
export async function withRepo<T>(
  scope: Pick<CommandScope, "workspace" | "caller">,
  name: string,
  need: "read" | "write" | "tree",
  fn: (repo: Repository) => Promise<T>,
  { open = false }: { open?: boolean } = {},
): Promise<T> {
  const project = projectOf(scope, await projectNamed(scope, name));
  const access = accessOf(scope, project);
  access.assertGit(need === "read" ? "read" : "write", open);
  return serial(scope.workspace, project.root, async () => {
    if (need === "tree") await assertWholeWritable(project, access.writable);
    try {
      return await fn({
        run: (operation, input, lending) =>
          perform(project, operation, input, lending).catch(refusedIn(project)),
        visible: access.visible,
        tells: access.tells,
      });
    } finally {
      // refused or not: a pull that ends in a conflict wrote too
      if (need !== "read") tellWritten(project);
    }
  });
}
