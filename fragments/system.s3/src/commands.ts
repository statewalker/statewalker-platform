// The S3 fragment's commands, each with its menu items. A connection is a project of the
// workspace (`s3-<id>`) whose storage spec holds the whole connection. It is the user's mount,
// stored in their profile (every runtime of theirs mounts it), and its secret key is in their
// vault: the spec holds a reference, `vault:system.s3/s3-<id>.secret-access-key`, which the files
// fragment fills in for each call to its instance, the one that opens the bucket (./backend.ts).
// Every answer leaves the secret key out, and the dialogs never show it back: editing leaves it
// empty ("leave empty to keep"). What a caller can act on fails with the token's declared error
// (`fail`); the storages page and the explorer reload on the changes announced.
//
// Source: statewalker-platform apps/files fragments/system.s3/client/commands.ts and connections.ts
// (add, edit, remove, test, list; the id from the name; a changed endpoint, bucket, prefix or key
// id asks for the secret again).

import type { CommandToken, Ctx, Mount, Workspace } from "@statewalker/core.sdk";
import { command, fail, isVaultRef, Vault, Views } from "@statewalker/core.sdk";
import { FilesRefreshed } from "@statewalker/system.explorer/api";
import {
  ConfigureMount,
  MAX_MOUNT_NAME,
  type MountedStorage,
  MountStorage,
  ProjectFiles,
  Unmount,
} from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  AddConnection,
  EditConnection,
  ListConnections,
  RemoveConnection,
  ID as S3,
  type S3Connection,
  type S3ConnectionInfo,
  type S3ConnectionInput,
  ShowStorages,
  STORAGES_TYPE,
  STORAGES_VIEW,
  StoragesChanged,
  TestConnection,
} from "./api.js";
import { explain } from "./reasons.js";
import { S3_TYPE } from "./storage-type.js";

const PREFIX = "s3-";
/** Changing one of these needs the secret key again. */
const KEY_FIELDS = ["endpoint", "bucket", "prefix", "accessKeyId"] as const;

/** Where a storage's secret key is in the user's vault. */
const secretKey = (project: string, kept?: string) =>
  isVaultRef(kept) ? kept.slice("vault:".length) : `${S3}/${project}.secret-access-key`;

const specOf = (project: Mount) =>
  (project.options.files as { backend?: string; s3?: S3Connection } | undefined) ?? {};

const s3Projects = (workspace: Workspace) =>
  workspace.mounts().filter((p) => p.name.startsWith(PREFIX) && specOf(p).backend === "s3");

export const infoOf = (project: Mount): S3ConnectionInfo => {
  const s3 = specOf(project).s3 as S3Connection;
  return {
    id: project.name.slice(PREFIX.length),
    title: String(project.options.title ?? project.name),
    project: project.name,
    endpoint: s3.endpoint,
    region: s3.region,
    bucket: s3.bucket,
    prefix: s3.prefix ?? "",
    pathStyle: s3.pathStyle !== false,
    accessKeyId: s3.accessKeyId,
  };
};

const find = (workspace: Workspace, id: string) =>
  s3Projects(workspace).find((p) => p.name === `${PREFIX}${id}`);

/** The storage `id`, or the command's declared `not-found`. */
const projectOf = <A, R>(
  token: CommandToken<A, R, { "not-found": { id: string } }>,
  workspace: Workspace,
  id: string,
): Mount => find(workspace, id) ?? fail(token, "not-found", { id });

/** One listing of the bucket (under the prefix), with the stored key. */
export async function test(project: Mount) {
  try {
    for await (const _ of project.require(ProjectFiles).files.list("/")) break;
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: String((e as Error)?.message ?? e) };
  }
}

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "storage";

/** The connection the fields give (dialog answers included), or the declared error of what
 * misses: a field, an endpoint URL. */
function connectionOf<A, R>(
  token: CommandToken<A, R, { missing: { field: string }; "not-endpoint": { endpoint: string } }>,
  c: S3ConnectionInput,
): S3Connection {
  for (const field of ["endpoint", "bucket", "accessKeyId", "secretAccessKey"] as const)
    if (!c[field]) fail(token, "missing", { field });
  if (!/^https?:\/\//.test(c.endpoint ?? ""))
    fail(token, "not-endpoint", { endpoint: String(c.endpoint) });
  return {
    endpoint: String(c.endpoint).replace(/\/+$/, ""),
    region: c.region || "us-east-1",
    bucket: String(c.bucket),
    prefix: (c.prefix ?? "").replace(/^\/+|\/+$/g, ""),
    pathStyle: c.pathStyle !== false,
    accessKeyId: String(c.accessKeyId),
    secretAccessKey: String(c.secretAccessKey),
  };
}

/** Puts the secret key of `project` in the caller's vault: its reference, or the declared `vault`
 * error with the vault's reason (locked: no page to unseal it). */
async function keep<A, R>(
  token: CommandToken<A, R, { vault: { reason: string } }>,
  ctx: Ctx,
  project: string,
  secret: string,
  kept?: string,
): Promise<string> {
  try {
    return await ctx.get(Vault).put(secretKey(project, kept), secret, { caller: ctx.caller });
  } catch (e) {
    return fail(token, "vault", { reason: String((e as Error)?.message ?? e) });
  }
}

/** What a form of system.files answered, as a connection. */
function answered(ctx: Ctx, m: MountedStorage | { cancelled: true }) {
  if ("cancelled" in m) return m;
  const project = ctx.workspace.mount(m.name);
  changed(ctx);
  return { ...infoOf(project), status: m.status };
}

/** The storages changed: the storages page reloads, and the explorer's views (a mount came or
 * went). */
function changed(ctx: Ctx) {
  ctx.workspace.publish(StoragesChanged, {});
  ctx.workspace.publish(FilesRefreshed, {});
}

export const commands = () => [
  command(AddConnection, async (ctx, given) => {
    const { workspace, runtime } = ctx;
    if (!runtime.backends().includes("s3")) fail(AddConnection, "no-s3", {});
    if (!(given.endpoint && given.bucket && given.accessKeyId && given.secretAccessKey)) {
      const { id, title, ...values } = given;
      const name = id && `${PREFIX}${id}`.slice(0, MAX_MOUNT_NAME);
      if (name && (await runtime.mountNames()).includes(name))
        fail(AddConnection, "exists", { id: String(id) });
      // the same form as the explorer's, filled with what is given
      const mounted = await runtime.run(MountStorage, {
        type: S3_TYPE,
        ...(title ? { title } : {}),
        ...(name ? { name } : {}),
        values,
        ask: true,
      });
      return answered(ctx, mounted);
    }
    const c = given;
    const taken = new Set(workspace.mounts().map((p) => p.name));
    // a given id is checked by the input's schema; one made from the name is always one
    let id = c.id ?? slug(c.title || c.bucket || "");
    if (!c.id)
      for (let i = 2; taken.has(`${PREFIX}${id}`); i++)
        id = `${slug(c.title || c.bucket || "")}-${i}`;
    if (taken.has(`${PREFIX}${id}`)) fail(AddConnection, "exists", { id });
    const s3 = connectionOf(AddConnection, c);
    s3.secretAccessKey = await keep(AddConnection, ctx, `${PREFIX}${id}`, s3.secretAccessKey);
    await runtime.addMount({
      name: `${PREFIX}${id}`,
      title: c.title || s3.bucket,
      files: { backend: "s3", s3, type: S3_TYPE },
    });
    const project = find(workspace, id);
    if (!project) throw new Error(`S3 storage "${id}" was not mounted`);
    const status = await test(project);
    ctx.get(Workbench).notify(
      status.ok ? "success" : "warning",
      status.ok
        ? await ctx.t("note.mounted", 'S3 storage "{id}" mounted', { id })
        : await ctx.t("note.unavailable", 'S3 storage "{id}" is unavailable: {error}', {
            id,
            error: await explain(ctx, infoOf(project), status.error),
          }),
    );
    changed(ctx);
    return { ...infoOf(project), status };
  }),

  command(EditConnection, async (ctx, { id, ask: show = true, ...changes }) => {
    const { workspace, runtime } = ctx;
    const project = projectOf(EditConnection, workspace, id);
    const old = infoOf(project);
    const stored = specOf(project).s3 as S3Connection;
    if (show) {
      const { title, ...values } = changes;
      const saved = await runtime.run(ConfigureMount, {
        name: project.name,
        ...(title === undefined ? {} : { title }),
        values,
        ask: true,
      });
      return answered(ctx, saved);
    }
    const c: S3ConnectionInput = { ...old, ...changes };
    const keyChanged = KEY_FIELDS.some((k) => (c[k] ?? "") !== (old[k] ?? ""));
    if (!c.secretAccessKey) {
      if (keyChanged) fail(EditConnection, "secret-again", {});
      c.secretAccessKey = stored.secretAccessKey;
    }
    const s3 = connectionOf(EditConnection, c);
    if (!isVaultRef(s3.secretAccessKey))
      s3.secretAccessKey = await keep(
        EditConnection,
        ctx,
        project.name,
        s3.secretAccessKey,
        stored.secretAccessKey,
      );
    // where it is mounted, and the rules on its files, stay
    await runtime.updateMount(project.name, {
      title: c.title || s3.bucket,
      files: { backend: "s3", s3, type: S3_TYPE },
    });
    const edited = find(workspace, id);
    if (!edited) throw new Error(`S3 storage "${id}" was not mounted again`);
    const status = await test(edited);
    ctx.get(Workbench).notify(
      status.ok ? "success" : "warning",
      status.ok
        ? await ctx.t("note.saved", 'S3 storage "{id}" saved', { id })
        : await ctx.t("note.failed", 'S3 storage "{id}": {error}', {
            id,
            error: await explain(ctx, infoOf(edited), status.error),
          }),
    );
    changed(ctx);
    return { ...infoOf(edited), status };
  }),

  command(RemoveConnection, async (ctx, { id, confirm = true }) => {
    const { workspace, runtime } = ctx;
    const project = projectOf(RemoveConnection, workspace, id);
    if (confirm) {
      const answer = await ctx.get(Workbench).ask({
        title: await ctx.t("remove.title", "Remove {title}?", { title: infoOf(project).title }),
        message: await ctx.t(
          "remove.message",
          "It is unmounted and its keys are forgotten. The bucket is not touched.",
        ),
        choices: [
          { id: "remove", label: await ctx.t("remove.ok", "Remove"), variant: "destructive" },
          { id: "cancel", label: await ctx.t("form.cancel", "Cancel") },
        ],
      });
      if (answer.choice !== "remove") return { removed: false };
    }
    // its editors close and its secret goes with it
    await runtime.run(Unmount, { name: project.name, confirm: false });
    changed(ctx);
    return { removed: true };
  }),

  command(TestConnection, async (ctx, { id }) => {
    const project = projectOf(TestConnection, ctx.workspace, id);
    const status = await test(project);
    ctx.get(Workbench).notify(
      status.ok ? "success" : "error",
      status.ok
        ? await ctx.t("note.answers", 'S3 storage "{id}" answers', { id })
        : await ctx.t("note.failed", 'S3 storage "{id}": {error}', {
            id,
            error: await explain(ctx, infoOf(project), status.error),
          }),
    );
    return status;
  }),

  command(ListConnections, async (ctx) => ({
    connections: s3Projects(ctx.workspace).map(infoOf),
  })),

  command(
    ShowStorages,
    async (ctx) => ({
      surfaceId: await ctx.get(Views).open({ id: STORAGES_VIEW, type: STORAGES_TYPE }),
    }),
    {
      menu: { menu: "view", group: "files", order: 4, icon: "cloud" },
    },
  ),
];

export { STORAGES_TYPE, s3Projects };
