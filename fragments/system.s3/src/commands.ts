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
import { FilesRefreshed, TITLE_MENU } from "@statewalker/system.explorer/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { type DialogInput, Workbench } from "@statewalker/system.workbench/api";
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

const PREFIX = "s3-";
/** Changing one of these needs the secret key again. */
const KEY_FIELDS = ["endpoint", "bucket", "prefix", "accessKeyId"] as const;

/** Where a storage's secret key is in the user's vault. */
const secretKey = (project: string) => `${S3}/${project}.secret-access-key`;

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

/** The connection's form: every field, the secret empty (a password field). */
const inputs = async (ctx: Ctx, c: S3ConnectionInput, editing: boolean): Promise<DialogInput[]> => [
  { name: "title", label: await ctx.t("form.name", "Name"), value: c.title ?? "" },
  {
    name: "endpoint",
    label: await ctx.t("form.endpoint", "Endpoint"),
    value: c.endpoint ?? "",
    placeholder: "https://s3.amazonaws.com",
  },
  { name: "region", label: await ctx.t("form.region", "Region"), value: c.region ?? "us-east-1" },
  { name: "bucket", label: await ctx.t("form.bucket", "Bucket"), value: c.bucket ?? "" },
  {
    name: "prefix",
    label: await ctx.t("form.prefix", "Folder in the bucket (optional)"),
    value: c.prefix ?? "",
  },
  {
    name: "pathStyle",
    label: await ctx.t("form.pathStyle", "Path-style addresses (MinIO, RustFS)"),
    type: "checkbox",
    value: c.pathStyle !== false,
  },
  {
    name: "accessKeyId",
    label: await ctx.t("form.accessKeyId", "Access key ID"),
    value: c.accessKeyId ?? "",
  },
  {
    name: "secretAccessKey",
    label: await ctx.t("form.secret", "Secret access key"),
    type: "password",
    value: "",
    ...(editing ? { placeholder: await ctx.t("form.keep", "Leave empty to keep") } : {}),
  },
];

async function ask(ctx: Ctx, title: string, c: S3ConnectionInput, editing: boolean) {
  const answer = await ctx.get(Workbench).ask({
    title,
    message: await ctx.t(
      "form.message",
      "The secret key is kept in your vault and is never shown again.",
    ),
    inputs: await inputs(ctx, c, editing),
    choices: [
      { id: "save", label: await ctx.t("form.save", "Save"), variant: "primary" },
      { id: "cancel", label: await ctx.t("form.cancel", "Cancel") },
    ],
  });
  if (answer.choice !== "save") return undefined;
  const v = answer.values;
  return {
    ...c,
    title: String(v.title ?? ""),
    endpoint: String(v.endpoint ?? ""),
    region: String(v.region ?? ""),
    bucket: String(v.bucket ?? ""),
    prefix: String(v.prefix ?? ""),
    pathStyle: v.pathStyle !== false,
    accessKeyId: String(v.accessKeyId ?? ""),
    secretAccessKey: String(v.secretAccessKey ?? ""),
  };
}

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
): Promise<string> {
  try {
    return await ctx.get(Vault).put(secretKey(project), secret, { caller: ctx.caller });
  } catch (e) {
    return fail(token, "vault", { reason: String((e as Error)?.message ?? e) });
  }
}

/** The storages changed: the storages page reloads, and the explorer's views (a mount came or
 * went). */
function changed(ctx: Ctx) {
  ctx.workspace.publish(StoragesChanged, {});
  ctx.workspace.publish(FilesRefreshed, {});
}

export const commands = () => [
  command(
    AddConnection,
    async (ctx, given) => {
      const { workspace, runtime } = ctx;
      const complete = !!(
        given.endpoint &&
        given.bucket &&
        given.accessKeyId &&
        given.secretAccessKey
      );
      const c = complete
        ? given
        : await ask(ctx, await ctx.t("add.title", "Add S3 Storage"), given, false);
      if (!c) return { cancelled: true as const };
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
        files: { backend: "s3", s3 },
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
    },
    {
      menu: [
        { menu: "file", group: "open.storage", order: 1 },
        { menu: TITLE_MENU, title: "Add S3 Storage…", group: "project", icon: "cloud" },
      ],
    },
  ),

  command(EditConnection, async (ctx, { id, ask: show = true, ...changes }) => {
    const { workspace, runtime } = ctx;
    const project = projectOf(EditConnection, workspace, id);
    const old = infoOf(project);
    const stored = specOf(project).s3 as S3Connection;
    const c = show
      ? await ask(
          ctx,
          await ctx.t("edit.title", "Edit {title}", { title: old.title }),
          { ...old, ...changes },
          true,
        )
      : { ...old, ...changes };
    if (!c) return { cancelled: true as const };
    const keyChanged = KEY_FIELDS.some((k) => (c[k] ?? "") !== (old[k] ?? ""));
    if (!c.secretAccessKey) {
      if (keyChanged) fail(EditConnection, "secret-again", {});
      c.secretAccessKey = stored.secretAccessKey;
    }
    const s3 = connectionOf(EditConnection, c);
    if (!isVaultRef(s3.secretAccessKey))
      s3.secretAccessKey = await keep(EditConnection, ctx, project.name, s3.secretAccessKey);
    await runtime.removeMount(project.name);
    await runtime.addMount({
      name: project.name,
      title: c.title || s3.bucket,
      files: { backend: "s3", s3 },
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
    const { workspace, runtime, caller } = ctx;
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
    const views = ctx.get(Views);
    for (const v of await views.list()) if (v.startsWith(`editor:${project.root}/`)) views.close(v);
    await runtime.removeMount(project.name);
    await ctx.get(Vault).remove(secretKey(project.name), { caller });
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
      menu: [
        { menu: "view", group: "files", order: 4 },
        { menu: "settings", title: "S3 Storages…" },
      ],
    },
  ),
];

export { STORAGES_TYPE, s3Projects };
