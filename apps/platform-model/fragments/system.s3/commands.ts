// The S3 fragment's commands. A connection is a project of the workspace (`s3-<id>`) whose
// storage spec holds the whole connection. It is the user's mount, stored in their profile (every
// runtime of theirs mounts it), and its secret key is in their vault: the spec holds a reference,
// `vault:system.s3/s3-<id>.secret-access-key`, which the files fragment fills in for each call to its
// instance, the one that opens the bucket (src/storage/s3/backend.ts). Every answer leaves the
// secret key out, and the dialogs never show it back: editing leaves it empty ("leave empty to
// keep").
//
// Source: statewalker-platform apps/files fragments/system.s3/client/commands.ts and connections.ts
// (add, edit, remove, test, list; the id from the name; a changed endpoint, bucket, prefix or key
// id asks for the secret again).

import { command } from "../../src/model/fragment.ts";
import { isVaultRef, Vault, Views } from "../../src/model/runtime-api.ts";
import type { Project, Workspace } from "../../src/model/workspace.ts";
import type { S3Connection } from "../../src/storage/s3/backend.ts";
import { ProjectFiles } from "../system.files/api.ts";
import { L10n, type Translate } from "../system.l10n/api.ts";
import { type DialogInput, Workbench } from "../system.workbench/api.ts";
import {
  AddConnection,
  EditConnection,
  ListConnections,
  RemoveConnection,
  ID as S3,
  type S3ConnectionInfo,
  type S3ConnectionInput,
  ShowStorages,
  STORAGES_VIEW,
  TestConnection,
} from "./api.ts";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(S3);

export const STORAGES_TYPE = `${S3}/storages`;
const PREFIX = "s3-";
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Changing one of these needs the secret key again. */
const KEY_FIELDS = ["endpoint", "bucket", "prefix", "accessKeyId"] as const;

/** Where a storage's secret key is in the user's vault. */
const secretKey = (project: string) => `${S3}/${project}.secret-access-key`;

const specOf = (project: Project) =>
  (project.options.files as { backend?: string; s3?: S3Connection } | undefined) ?? {};

const s3Projects = (workspace: Workspace) =>
  workspace.projects().filter((p) => p.name.startsWith(PREFIX) && specOf(p).backend === "s3");

export const infoOf = (project: Project): S3ConnectionInfo => {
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

function projectOf(workspace: Workspace, id: string) {
  const project = s3Projects(workspace).find((p) => p.name === `${PREFIX}${id}`);
  if (!project) throw new Error(`No S3 storage "${id}"`);
  return project;
}

/** One listing of the bucket (under the prefix), with the stored key. */
export async function test(project: Project) {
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
const inputs = (t: Translate, c: S3ConnectionInput, editing: boolean): DialogInput[] => [
  { name: "title", label: t("form.name", "Name"), value: c.title ?? "" },
  {
    name: "endpoint",
    label: t("form.endpoint", "Endpoint"),
    value: c.endpoint ?? "",
    placeholder: "https://s3.amazonaws.com",
  },
  { name: "region", label: t("form.region", "Region"), value: c.region ?? "us-east-1" },
  { name: "bucket", label: t("form.bucket", "Bucket"), value: c.bucket ?? "" },
  {
    name: "prefix",
    label: t("form.prefix", "Folder in the bucket (optional)"),
    value: c.prefix ?? "",
  },
  {
    name: "pathStyle",
    label: t("form.pathStyle", "Path-style addresses (MinIO, RustFS)"),
    type: "checkbox",
    value: c.pathStyle !== false,
  },
  {
    name: "accessKeyId",
    label: t("form.accessKeyId", "Access key ID"),
    value: c.accessKeyId ?? "",
  },
  {
    name: "secretAccessKey",
    label: t("form.secret", "Secret access key"),
    type: "password",
    value: "",
    ...(editing ? { placeholder: t("form.keep", "Leave empty to keep") } : {}),
  },
];

async function ask(workspace: Workspace, title: string, c: S3ConnectionInput, editing: boolean) {
  const t = await textsOf(workspace);
  const answer = await workspace.require(Workbench).ask({
    title,
    message: t("form.message", "The secret key is kept in your vault and is never shown again."),
    inputs: inputs(t, c, editing),
    choices: [
      { id: "save", label: t("form.save", "Save"), variant: "primary" },
      { id: "cancel", label: t("form.cancel", "Cancel") },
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

function connectionOf(c: S3ConnectionInput): S3Connection {
  for (const k of ["endpoint", "bucket", "accessKeyId", "secretAccessKey"] as const)
    if (!c[k]) throw new Error(`S3 storage: ${k} is needed`);
  if (!/^https?:\/\//.test(c.endpoint ?? "")) throw new Error(`Not an endpoint URL: ${c.endpoint}`);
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

async function refresh(workspace: Workspace) {
  const views = workspace.require(Views);
  for (const id of await views.list()) void views.reload(id);
}

export const commands = () => [
  command(
    AddConnection,
    async ({ workspace, runtime, caller }, given) => {
      const complete = !!(
        given.endpoint &&
        given.bucket &&
        given.accessKeyId &&
        given.secretAccessKey
      );
      const t = await textsOf(workspace);
      const c = complete
        ? given
        : await ask(workspace, t("add.title", "Add S3 Storage"), given, false);
      if (!c) return { cancelled: true as const };
      const taken = new Set(workspace.projects().map((p) => p.name));
      let id = c.id ?? slug(c.title || c.bucket || "");
      if (!ID.test(id)) throw new Error(`Not a storage id: "${id}"`);
      if (!c.id)
        for (let i = 2; taken.has(`${PREFIX}${id}`); i++)
          id = `${slug(c.title || c.bucket || "")}-${i}`;
      if (taken.has(`${PREFIX}${id}`)) throw new Error(`S3 storage "${id}" exists`);
      const s3 = connectionOf(c);
      s3.secretAccessKey = await workspace
        .require(Vault)
        .put(secretKey(`${PREFIX}${id}`), s3.secretAccessKey, { caller });
      await runtime.addProject({
        name: `${PREFIX}${id}`,
        title: c.title || s3.bucket,
        files: { backend: "s3", s3 },
      });
      const project = projectOf(workspace, id);
      const status = await test(project);
      workspace.require(Workbench).notify(
        status.ok ? "success" : "warning",
        status.ok
          ? t("note.mounted", 'S3 storage "{id}" mounted', { id })
          : t("note.unavailable", 'S3 storage "{id}" is unavailable: {error}', {
              id,
              error: status.error,
            }),
      );
      await refresh(workspace);
      return { ...infoOf(project), status };
    },
    "Add S3 Storage…",
  ),

  command(
    EditConnection,
    async ({ workspace, runtime, caller }, { id, ask: show = true, ...changes }) => {
      const t = await textsOf(workspace);
      const project = projectOf(workspace, id);
      const old = infoOf(project);
      const stored = specOf(project).s3 as S3Connection;
      const c = show
        ? await ask(
            workspace,
            t("edit.title", "Edit {title}", { title: old.title }),
            { ...old, ...changes },
            true,
          )
        : { ...old, ...changes };
      if (!c) return { cancelled: true as const };
      const keyChanged = KEY_FIELDS.some((k) => (c[k] ?? "") !== (old[k] ?? ""));
      if (!c.secretAccessKey) {
        if (keyChanged)
          throw new Error(
            t(
              "error.secretAgain",
              "A new endpoint, bucket, folder or key ID needs the secret key again",
            ),
          );
        c.secretAccessKey = stored.secretAccessKey;
      }
      const s3 = connectionOf(c);
      if (!isVaultRef(s3.secretAccessKey))
        s3.secretAccessKey = await workspace
          .require(Vault)
          .put(secretKey(project.name), s3.secretAccessKey, { caller });
      await runtime.removeProject(project.name);
      await runtime.addProject({
        name: project.name,
        title: c.title || s3.bucket,
        files: { backend: "s3", s3 },
      });
      const edited = projectOf(workspace, id);
      const status = await test(edited);
      workspace
        .require(Workbench)
        .notify(
          status.ok ? "success" : "warning",
          status.ok
            ? t("note.saved", 'S3 storage "{id}" saved', { id })
            : t("note.failed", 'S3 storage "{id}": {error}', { id, error: status.error }),
        );
      await refresh(workspace);
      return { ...infoOf(edited), status };
    },
    "Edit S3 Storage…",
  ),

  command(
    RemoveConnection,
    async ({ workspace, runtime, caller }, { id, confirm = true }) => {
      const project = projectOf(workspace, id);
      if (confirm) {
        const t = await textsOf(workspace);
        const answer = await workspace.require(Workbench).ask({
          title: t("remove.title", "Remove {title}?", { title: infoOf(project).title }),
          message: t(
            "remove.message",
            "It is unmounted and its keys are forgotten. The bucket is not touched.",
          ),
          choices: [
            { id: "remove", label: t("remove.ok", "Remove"), variant: "destructive" },
            { id: "cancel", label: t("form.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "remove") return { removed: false };
      }
      const views = workspace.require(Views);
      for (const v of await views.list())
        if (v.startsWith(`editor:${project.root}/`)) views.close(v);
      await runtime.removeProject(project.name);
      await workspace.require(Vault).remove(secretKey(project.name), { caller });
      await refresh(workspace);
      return { removed: true };
    },
    "Remove S3 Storage",
  ),

  command(
    TestConnection,
    async ({ workspace }, { id }) => {
      const status = await test(projectOf(workspace, id));
      const t = await textsOf(workspace);
      workspace
        .require(Workbench)
        .notify(
          status.ok ? "success" : "error",
          status.ok
            ? t("note.answers", 'S3 storage "{id}" answers', { id })
            : t("note.failed", 'S3 storage "{id}": {error}', { id, error: status.error }),
        );
      return status;
    },
    "Test S3 Connection",
  ),

  command(
    ListConnections,
    async ({ workspace }) => ({ connections: s3Projects(workspace).map(infoOf) }),
    "S3 storages",
  ),

  command(
    ShowStorages,
    async ({ workspace }) => ({
      surfaceId: await workspace.require(Views).open({ id: STORAGES_VIEW, type: STORAGES_TYPE }),
    }),
    "S3 Storages",
  ),
];

export { s3Projects };
