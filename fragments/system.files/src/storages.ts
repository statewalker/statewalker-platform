// Mounting storages by their kinds (statewalker/statewalker-root#1135): `StorageTypes` says what
// each kind asks for and the spec its answers make, and three commands do the rest for all of
// them, from the explorer's buttons, the settings and agents alike: MountStorage and
// ConfigureMount, which show the kind's form when no values are given, and Reconnect. A password
// goes to the person's vault first: a type's `toSpec` gets its `vault:` reference, never the
// secret, so no spec can hold one, and no form shows one again.

import {
  Access,
  type Ctx,
  command,
  isPageBackend,
  isVaultRef,
  type Mount,
  mountPointOf,
  Vault,
} from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { type DialogInput, Workbench } from "@statewalker/system.workbench/api";
import { reopenStorage, Storage, storageOf } from "./adapters.js";
import {
  ConfigureMount,
  FileSelection,
  type FilesSpec,
  ListStorageTypes,
  MAX_MOUNT_NAME,
  type MountedStorage,
  MountStorage,
  ProjectFiles,
  Reconnect,
  type StorageTexts,
  type StorageType,
  type StorageTypeInfo,
  StorageTypes,
  type StorageValues,
} from "./api.js";
import { restartWatch } from "./changes.js";
import { followEditors } from "./editors.js";
import { Refusal, refusing, resourceAt } from "./failures.js";
import { isPicked, type KeptElsewhere } from "./kept-git.js";
import { ask } from "./ops.js";

/** A kind of storage as contributed: the fragment `source`, whose texts say it. */
interface Known {
  type: StorageType;
  source: string;
}

/** Every kind of storage known here, in the order they are offered; one id, its best provider. */
function known({ workspace }: Pick<Ctx, "workspace">): Known[] {
  const byId = new Map<string, Known>();
  for (const p of workspace.registry.match(workspace, StorageTypes.id)) {
    const type = p.create(workspace) as StorageType | undefined;
    if (type && !byId.has(type.id)) byId.set(type.id, { type, source: p.source });
  }
  const order = (k: Known) => k.type.order ?? 50;
  return [...byId.values()].sort(
    (a, b) => order(a) - order(b) || a.type.title.localeCompare(b.type.title),
  );
}

/** Those a new mount can have: the host has the backend, or a page keeps the storage. */
const offered = (ctx: Ctx) => {
  const backends = ctx.runtime.backends();
  return known(ctx).filter(
    ({ type }) =>
      type.offered !== false &&
      (!!type.open || isPageBackend(type.backend) || backends.includes(type.backend)),
  );
};

/** A mount's kind: the one it was mounted as, else (an older mount) the first of its backend. */
export function typeOf(at: Pick<Ctx, "workspace">, mount: Mount): Known | undefined {
  const spec = storageOf(mount);
  const all = known(at);
  return (
    all.find((k) => k.type.id === spec.type && k.type.backend === spec.backend) ??
    all.find((k) => k.type.backend === spec.backend)
  );
}

/** What the storage at `root` is a copy of files as, when it is of a kind that only its fragment
 * mounts: a deployment, a version. */
export async function copyOf(ctx: Ctx, root: string): Promise<{ copy?: string }> {
  const mount = ctx.workspace.storages().find((m) => m.root === root);
  const k = mount && typeOf(ctx, mount);
  return k?.type.offered === false ? { copy: (await told(ctx, k)).title } : {};
}

/** The texts of the fragment that contributes the kind. */
async function inTexts(ctx: Ctx, { source }: Known): Promise<StorageTexts> {
  const say = await ctx.get(L10n).translator(source);
  return { t: async (key, english, params) => say(key, english, params) };
}

/** A kind of storage in the interface language. */
async function told(ctx: Ctx, k: Known): Promise<StorageTypeInfo> {
  const say = await ctx.get(L10n).translator(k.source);
  const { type } = k;
  const at = `storages.${type.id}`;
  return {
    id: type.id,
    title: say(`${at}.title`, type.title),
    icon: type.icon,
    ...(type.help ? { help: say(`${at}.help`, type.help) } : {}),
    backend: type.backend,
    parameters: type.parameters.map((p) => ({
      name: p.name,
      label: say(`${at}.${p.name}.label`, p.label),
      type: p.type ?? "text",
      required: p.required === true,
      ...(p.placeholder ? { placeholder: say(`${at}.${p.name}.placeholder`, p.placeholder) } : {}),
      ...(p.help ? { help: say(`${at}.${p.name}.help`, p.help) } : {}),
      ...(p.default === undefined ? {} : { default: p.default }),
      ...(p.options
        ? {
            options: p.options.map(({ value, label }) => ({
              value,
              label: say(`${at}.${p.name}.options.${value}`, label),
            })),
          }
        : {}),
    })),
  };
}

// ---- values ----------------------------------------------------------------------------------

const labelOf = (info: StorageTypeInfo, name: string) =>
  info.parameters.find((p) => p.name === name)?.label ?? name;

/** `given` as the parameters take them (`base`, else their defaults, where one is absent), or the
 * first thing wrong with them. A password that is kept is its reference. */
async function valuesOf(
  ctx: Ctx,
  k: Known,
  info: StorageTypeInfo,
  given: StorageValues,
  base: StorageValues = {},
): Promise<StorageValues> {
  const { type } = k;
  const extra = Object.keys(given).find((name) => !type.parameters.some((p) => p.name === name));
  if (extra !== undefined)
    throw new Refusal(
      "bad-parameter",
      { name: extra, reason: `"${type.id}" has no parameter "${extra}"` },
      "{reason}",
    );
  const out: StorageValues = {};
  const elsewhere = moved(type, base, given);
  for (const p of type.parameters) {
    const value = given[p.name] ?? base[p.name] ?? p.default;
    if (p.type === "checkbox") out[p.name] = value === true || value === "true";
    else if (p.type === "password") out[p.name] = String(given[p.name] || base[p.name] || "");
    else out[p.name] = String(value ?? "").trim();
    if (p.type === "password" && !given[p.name] && base[p.name] && elsewhere)
      throw new Refusal(
        "secret-again",
        { name: p.name, label: labelOf(info, p.name) },
        "Another store or account needs its secret again: {label}",
      );
    if (p.required && out[p.name] === "")
      throw new Refusal(
        "missing-parameter",
        { name: p.name, label: labelOf(info, p.name) },
        "{label} is needed",
      );
    if (p.type === "select" && !p.options?.some((o) => o.value === out[p.name]))
      throw new Refusal(
        "bad-parameter",
        { name: p.name, reason: `${labelOf(info, p.name)}: "${out[p.name]}"` },
        "{reason}",
      );
  }
  const problem = await type.validate?.(out, await inTexts(ctx, k));
  if (problem)
    throw new Refusal("bad-parameter", { name: problem.name, reason: problem.message }, "{reason}");
  return out;
}

/** Whether a changed value names another store or account than `base` does. */
function moved(type: StorageType, base: StorageValues, given: StorageValues) {
  return type.parameters.some(
    (p) =>
      p.identity &&
      p.type !== "password" &&
      given[p.name] !== undefined &&
      String(given[p.name]).trim() !== String(base[p.name] ?? p.default ?? "").trim(),
  );
}

const keyOf = (ref: string) => ref.slice("vault:".length);

/** The values with each typed secret in the caller's vault, its reference in its place: under the
 * key it had, else the mount's own. `undo` forgets the new ones. */
async function sealed(
  ctx: Ctx,
  type: StorageType,
  mount: string,
  values: StorageValues,
  before: StorageValues = {},
) {
  const vault = ctx.get(Vault);
  const out = { ...values };
  const added: string[] = [];
  const undo = async () => {
    for (const key of added.splice(0)) await vault.remove(key, { caller: ctx.caller });
  };
  try {
    for (const p of type.parameters) {
      const value = values[p.name];
      const ref = before[p.name];
      if (p.type !== "password" || !value || value === ref) continue;
      const had = isVaultRef(ref) && owns(mount, keyOf(ref));
      const key = had ? keyOf(ref) : `system.files/${mount}.${p.name}`;
      out[p.name] = await vault.put(key, String(value), { caller: ctx.caller });
      if (!had) added.push(key);
    }
  } catch (e) {
    await undo().catch(() => {});
    throw new Refusal(
      "vault-refused",
      { reason: String((e as Error)?.message ?? e) },
      "The secret was not stored: {reason}",
    );
  }
  return { values: out, undo };
}

/** Whether the vault's entry `key` was made for `mount` alone: `<fragment>/<mount>.<parameter>`. */
const owns = (mount: string, key: string) =>
  key.slice(key.indexOf("/") + 1).startsWith(`${mount}.`);

/** The vault entries `mount`'s spec refers to that are its own. */
export function secretsOf(mount: Mount): string[] {
  const keys = new Set<string>();
  const walk = (value: unknown): void => {
    if (isVaultRef(value) && owns(mount.name, keyOf(value))) keys.add(keyOf(value));
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(mount.options.files);
  return [...keys];
}

// ---- names and places --------------------------------------------------------------------------

/** Lower case, digits and "-", as a mount's name and its mount point's first segment are. */
const slug = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}+/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** `make(1)`, or with the first number that makes it free. */
function free(taken: Set<string>, make: (n: number) => string): string {
  for (let n = 1; ; n++) if (!taken.has(make(n))) return make(n);
}
const numbered = (base: string, max: number) => (n: number) => {
  const end = n > 1 ? `-${n}` : "";
  return `${base.slice(0, max - end.length).replace(/-+$/, "")}${end}`;
};

/** A mount point as stored; refused when it is not one, or is another mount's. */
function placeAt(ctx: Ctx, value: string, own?: string): string {
  let at: string;
  try {
    at = mountPointOf(value);
  } catch {
    throw new Refusal(
      "not-a-mount-point",
      { mountPoint: value },
      'Not a mount point: "{mountPoint}" (segments like "notes" or "cloud/team"; the first in lower case, digits and "-")',
    );
  }
  const other = ctx.workspace.mounts().find((m) => m.name !== own && m.mountPoint === at);
  if (other)
    throw new Refusal(
      "mount-point-taken",
      { mountPoint: at, title: other.title },
      '"{mountPoint}" is the mount point of {title}',
    );
  return at;
}

const trimmed = (path: string) => path.trim().replace(/^\/+|\/+$/g, "");

/** The folder `uri` as a path of the whole tree ("notes/docs"), "" for its top. */
function pathOf(ctx: Ctx, uri: string | undefined): string {
  if (!uri) return "";
  // a folder that only leads to the storages mounted in it is in no mount
  const folder = trimmed(uri.replace(/^resource:\/\//, ""));
  if (ctx.workspace.mounts().some((m) => m.mountPoint.startsWith(`${folder}/`))) return folder;
  const { mount, path } = resourceAt(ctx.workspace, uri);
  return path ? `${mount.mountPoint}/${path}` : mount.mountPoint;
}

// ---- a mount, changed and tried ------------------------------------------------------------------

const selectionOf = (ctx: Ctx) => ctx.workspace.getFor(FileSelection, ctx.caller);

/** Changes a mount; what shows its files follows it to its new place. */
export async function changeMount(
  ctx: Ctx,
  name: string,
  patch: { title?: string; mountPoint?: string; files?: FilesSpec },
): Promise<Mount> {
  const { workspace, runtime } = ctx;
  const from = workspace.mount(name).root;
  await runtime.updateMount(name, patch);
  const after = workspace.mount(name);
  if (after.root !== from) {
    await selectionOf(ctx)?.moved(from, after.root);
    await followEditors(workspace, from, after.root);
  }
  await selectionOf(ctx)?.refresh();
  return after;
}

/** Lists the mount's root once: whether its storage answers, or why it does not. */
async function tried(ctx: Ctx, mount: Mount, open?: () => Promise<void>): Promise<MountedStorage> {
  const k = typeOf(ctx, mount);
  const base = {
    name: mount.name,
    title: mount.title,
    mountPoint: mount.mountPoint,
    uri: mount.root,
    type: k?.type.id ?? "",
  };
  try {
    await open?.();
    for await (const _ of mount.require(ProjectFiles).files.list("/")) break;
    return { ...base, status: { ok: true } };
  } catch (e) {
    const said = String((e as Error)?.message ?? e);
    const explain = k?.type.explain?.bind(k.type);
    const error =
      k && explain
        ? await explain(await inTexts(ctx, k), storageOf(mount), said).catch(() => said)
        : said;
    return { ...base, status: { ok: false, error } };
  }
}

/** Opens a mount's storage anew, forgets what was read of it, and lists it. */
async function reconnected(ctx: Ctx, name: string): Promise<MountedStorage> {
  const { workspace } = ctx;
  // a new handle for the mount: what its resources kept of the old connection goes with them
  const mount = workspace.updateMount(name, {});
  const result = await tried(ctx, mount, () => reopenStorage(mount));
  await restartWatch(workspace, name);
  workspace.changed(mount.root);
  await selectionOf(ctx)?.refresh();
  return result;
}

const NOTES = {
  mounted: ["mounted.ok", "{title} is mounted at /{mountPoint}"],
  saved: ["saved.ok", "{title} is saved"],
  connected: ["connected.ok", "{title} is connected"],
} as const;

/** Who runs the command: their dialogs and notes are theirs alone (a folder's name may be hidden
 * from the others). Undefined for the runtime's own work: everyone's. */
const callerOf = (ctx: Ctx) => (ctx.caller ? ctx.runtime.principal().user : undefined);

/** Tells the caller how it went. */
async function tell(ctx: Ctx, what: keyof typeof NOTES, m: MountedStorage) {
  const [key, english] = NOTES[what];
  const message = m.status.ok
    ? await ctx.t(key, english, { title: m.title, mountPoint: m.mountPoint })
    : await ctx.t("storage.silent", "{title} does not answer: {error}", {
        title: m.title,
        error: m.status.error,
      });
  const user = callerOf(ctx);
  ctx.get(Workbench).notify(m.status.ok ? "success" : "warning", message, user ? { user } : {});
}

// ---- a picked folder's git histories ---------------------------------------------------------------

/** The folder a `.git` is the history of, as its person knows it, and the day it changed last. */
const folderOf = ({ path, title = "", used }: KeptElsewhere) =>
  `${title}${path.slice(0, -"/.git".length)} (${new Date(used).toISOString().slice(0, 10)})`;

/** Those of `all` whose files are in the folder that `mount` is: for each place without one, the one
 * with the most of them there. */
async function historiesIn(mount: Mount, all: KeptElsewhere[]): Promise<KeptElsewhere[]> {
  const { files } = mount.require(ProjectFiles);
  const found = new Map<string, { history: KeptElsewhere; share: number }>();
  for (const history of all) {
    if (await files.exists(history.path)) continue;
    const there = await Promise.all(history.files.map((file) => files.exists(file)));
    const share = there.filter(Boolean).length / there.length;
    if (share >= Math.max(0.5, found.get(history.path)?.share ?? 0))
      if (share !== found.get(history.path)?.share) found.set(history.path, { history, share });
  }
  return [...found.values()].map(({ history }) => history);
}

/** A folder picked by a browser that does not know it again (its data erased, another browser or
 * computer) is a new one here, and the git histories kept for it are not found. Those whose files
 * are in it are offered, to who administers the runtime alone (as do all who mount storages): they
 * may be of a folder that others do not see. Asked of a person who just answered a form (`asked`);
 * a call that gave its values is told where to ask, and waits for nobody. The storage is mounted
 * whatever comes of it. */
async function offerHistories(ctx: Ctx, mounted: MountedStorage, asked: boolean): Promise<void> {
  if (!ctx.caller || !mounted.status.ok) return;
  const { user, level } = ctx.runtime.principal();
  const mount = ctx.workspace.mount(mounted.name);
  const spec = storageOf(mount);
  if (level !== "admin" || !isPicked(spec)) return;
  const handle = String(spec.handle);
  const storage = ctx.workspace.requireFor(Storage, undefined);
  const { title } = mounted;
  try {
    const histories = await historiesIn(mount, await storage.histories(handle, title));
    if (!histories.length) return;
    const folders = histories.map(folderOf).join("\n");
    if (!asked) {
      const message = await ctx.t(
        "history.found",
        "This workspace keeps the git history of a folder with the files of {title}: {folders}. To use it here, choose Configure Storage…, then Save.",
        { title, folders: histories.map(folderOf).join(", ") },
      );
      ctx.get(Workbench).notify("info", message, { user });
      return;
    }
    const answer = await ask(ctx, {
      answeredBy: user,
      title: await ctx.t("history.title", "Bring back the git history?"),
      message: await ctx.t(
        "history.message",
        "This browser does not know {title} from before, but this workspace keeps the git history of a folder with the same files, last changed on the day shown:\n\n{folders}\n\nIf it is the same folder, its history can be used here.",
        { folders, title },
      ),
      choices: [
        { id: "ok", label: await ctx.t("history.ok", "Use This History"), variant: "primary" },
        { id: "cancel", label: await ctx.t("history.no", "Not This Folder") },
      ],
    });
    if (answer.choice !== "ok") return;
    for (const history of histories) {
      const copied = await storage.adopt(history.handle, handle, history.path).catch((e) => {
        console.error("a kept git history was not copied:", e);
        return false;
      });
      if (copied) continue;
      const message = await ctx.t(
        "history.failed",
        "The git history of {folder} was not brought back, and is still kept. To try again, choose Configure Storage…, then Save.",
        { folder: folderOf(history) },
      );
      ctx.get(Workbench).notify("warning", message, { user });
    }
    ctx.workspace.changed(mount.root);
    await selectionOf(ctx)?.refresh();
  } catch (e) {
    console.error("the kept git histories were not offered:", e);
  }
}

/** Whether git histories are kept here for the folder that `mount` is. */
export async function keepsHistories(mount: Mount): Promise<boolean> {
  const spec = storageOf(mount);
  if (!isPicked(spec)) return false;
  const storage = mount.workspace.requireFor(Storage, undefined);
  return (await storage.histories("")).some((h) => h.handle === spec.handle);
}

// ---- the form ------------------------------------------------------------------------------------

/** What the form asks again for, its fields as they were typed. */
const ASKED_AGAIN = [
  "missing-parameter",
  "bad-parameter",
  "secret-again",
  "not-a-mount-point",
  "mount-point-taken",
  "vault-refused",
];
/** A parameter's field in the form, apart from the form's own (its name, its place). */
const field = (name: string) => `parameter.${name}`;

interface Form {
  title: string;
  /** The form's own fields. */
  own: DialogInput[];
  /** The type's texts and parameters; undefined when the mount's kind is not known here. */
  info?: StorageTypeInfo;
  values: StorageValues;
  /** The passwords the mount has: their fields may stay empty. */
  kept?: StorageValues;
  ok: string;
}

/** Shows the form until `submit` takes what is typed; undefined when it is cancelled. A password
 * typed before a refusal is kept here, never sent back. */
async function filled<R>(
  ctx: Ctx,
  form: Form,
  submit: (own: Record<string, string>, values: StorageValues) => Promise<R>,
): Promise<R | undefined> {
  let { own, values } = form;
  let wrong = "";
  const secrets: StorageValues = {};
  const parameters = form.info?.parameters ?? [];
  const user = callerOf(ctx);
  for (;;) {
    const keep = await ctx.t("form.keep", "Leave empty to keep");
    const answer = await ask(ctx, {
      ...(user ? { answeredBy: user } : {}),
      title: form.title,
      ...(form.info?.help ? { message: form.info.help } : {}),
      ...(wrong ? { problem: wrong } : {}),
      inputs: [
        ...own,
        ...parameters.map((p): DialogInput => {
          const has = !!(secrets[p.name] || form.kept?.[p.name]);
          const secret = p.type === "password";
          return {
            name: field(p.name),
            label: p.label,
            type: p.type,
            value: secret
              ? ""
              : (values[p.name] ?? p.default ?? (p.type === "checkbox" ? false : "")),
            ...(p.required && !(secret && has) ? { required: true } : {}),
            ...(secret && has
              ? { placeholder: keep }
              : p.placeholder
                ? { placeholder: p.placeholder }
                : {}),
            ...(p.help ? { help: p.help } : {}),
            ...(p.options ? { options: p.options } : {}),
            ...(p.type === "folder" ? { names: "title" } : {}),
          };
        }),
      ],
      choices: [
        { id: "ok", label: form.ok, variant: "primary" },
        { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
      ],
    });
    if (answer.choice !== "ok") return undefined;
    const typed = answer.values;
    own = own.map((i) => ({ ...i, value: String(typed[i.name] ?? "") }));
    values = {};
    for (const p of parameters) {
      const value = typed[field(p.name)];
      if (p.type === "password") {
        if (value) secrets[p.name] = value;
      } else if (value !== undefined) values[p.name] = value;
    }
    try {
      const texts = Object.fromEntries(own.map((i) => [i.name, String(i.value ?? "")]));
      return await submit(texts, { ...values, ...secrets });
    } catch (e) {
      if (!(e instanceof Refusal) || !ASKED_AGAIN.includes(e.code)) throw e;
      wrong = await ctx.t(`error.${e.code}`, e.message, e.data);
    }
  }
}

/** The kind to mount: `id`'s, else picked from a list; undefined when cancelled. */
async function kindOf(ctx: Ctx, id: string | undefined): Promise<Known | undefined> {
  const all = offered(ctx);
  let picked = id;
  if (picked === undefined) {
    const user = callerOf(ctx);
    const answer = await ask(ctx, {
      ...(user ? { answeredBy: user } : {}),
      title: await ctx.t("mount.title", "Mount storage"),
      choices: [
        ...(await Promise.all(all.map((k) => told(ctx, k)))).map((t) => ({
          id: t.id,
          label: t.title,
          ...(t.help ? { help: t.help } : {}),
        })),
        { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
      ],
    });
    if (answer.choice === "cancel") return undefined;
    picked = answer.choice;
  }
  const kind = all.find((k) => k.type.id === picked);
  if (!kind)
    throw new Refusal("no-storage-type", { type: picked }, 'No storage type "{type}" here');
  return kind;
}

// ---- the commands ----------------------------------------------------------------------------------

/** The mount named `name`, or holding `uri`. */
function mountOf(ctx: Ctx, { name, uri }: { name?: string; uri?: string }): Mount {
  const wanted = name ?? (uri ? resourceAt(ctx.workspace, uri).mount.name : "");
  const mount = ctx.workspace.mounts().find((m) => m.name === wanted);
  if (!mount) throw new Refusal("no-mount", { name: wanted }, 'No project "{name}"');
  return mount;
}

const cancelled = { cancelled: true as const };

export const storages = () => [
  command(ListStorageTypes, async (ctx) => ({
    types: await Promise.all(offered(ctx).map((k) => told(ctx, k))),
  })),

  command(
    MountStorage,
    refusing(MountStorage, async (ctx, given) => {
      const { type: id, uri, mountPoint, title, name: wanted, values, ask: form } = given;
      const { workspace, runtime } = ctx;
      if (wanted && workspace.mounts().some((m) => m.name === wanted))
        throw new Refusal("mounted", { name: wanted }, '"{name}" is mounted');
      const parent = pathOf(ctx, uri);
      const k = await kindOf(ctx, id);
      if (!k) return cancelled;
      const { type } = k;
      const info = await told(ctx, k);

      const mount = async (name: string, folder: string, given: StorageValues) => {
        const checked = await valuesOf(ctx, k, info, given);
        const shown = name.trim() || info.title;
        const base = slug(shown) || type.id;
        const mounts = workspace.mounts();
        const points = new Set(mounts.map((m) => m.mountPoint));
        const inside = trimmed(folder);
        const at = placeAt(
          ctx,
          mountPoint ??
            free(points, (n) => `${inside ? `${inside}/` : ""}${numbered(base, 60)(n)}`),
        );
        // the owner's other runtimes have theirs too, and a name says where the secrets are
        const names = new Set(await runtime.mountNames());
        if (wanted && names.has(wanted))
          throw new Refusal("mounted", { name: wanted }, '"{name}" is mounted');
        const own = wanted ?? free(names, numbered(`${type.id}-${base}`, MAX_MOUNT_NAME));
        const { values: safe, undo } = await sealed(ctx, type, own, checked);
        try {
          await runtime.addMount({
            name: own,
            title: shown,
            mountPoint: at,
            files: { ...type.toSpec(safe, { name: own }), type: type.id },
          });
        } catch (e) {
          await undo().catch(() => {});
          throw e;
        }
        return own;
      };

      const name = !(form ?? !values)
        ? await mount(title ?? "", parent, values ?? {})
        : await filled(
            ctx,
            {
              title: await ctx.t("mount.typeTitle", "Mount: {type}", { type: info.title }),
              info,
              own: [
                {
                  name: "title",
                  label: await ctx.t("mount.name", "Name"),
                  value: title ?? "",
                  placeholder: info.title,
                },
                ...(mountPoint === undefined
                  ? [
                      {
                        name: "folder",
                        label: await ctx.t("mount.folder", "In folder"),
                        value: `/${parent}`,
                        help: await ctx.t(
                          "mount.folderHelp",
                          "Any path of the tree, such as /notes/docs. / is the top.",
                        ),
                      },
                    ]
                  : []),
              ],
              values: values ?? {},
              ok: await ctx.t("mount.ok", "Mount"),
            },
            (own, typed) => mount(own.title ?? "", own.folder ?? "", typed),
          );
      if (name === undefined) return cancelled;
      const result = await tried(ctx, workspace.mount(name));
      await selectionOf(ctx)?.refresh();
      await tell(ctx, "mounted", result);
      await offerHistories(ctx, result, form ?? !values);
      return result;
    }),
  ),

  command(
    ConfigureMount,
    refusing(ConfigureMount, async (ctx, { name, uri, title, mountPoint, values, ask: form }) => {
      const mount = mountOf(ctx, { name, uri });
      const spec = storageOf(mount);
      const k = typeOf(ctx, mount);
      const info = k && (await told(ctx, k));
      const before = k?.type.fromSpec(spec) ?? {};
      const passwords = k?.type.parameters.filter((p) => p.type === "password") ?? [];
      const kept = Object.fromEntries(
        passwords.flatMap((p) =>
          before[p.name] ? [[p.name, before[p.name] as string] as const] : [],
        ),
      );

      const save = async (newTitle: string, place: string, given: StorageValues) => {
        const at = placeAt(ctx, place, mount.name);
        let files: FilesSpec | undefined;
        if (k && info) {
          const checked = await valuesOf(ctx, k, info, given, before);
          const { values: safe, undo } = await sealed(ctx, k.type, mount.name, checked, before);
          const next = { ...k.type.toSpec(safe, { name: mount.name, spec }), type: k.type.id };
          // nothing of its storage changed: a mount declared without one stays as declared
          const { type: _, ...was } = spec;
          const { type: __, ...will } = next as FilesSpec;
          if (JSON.stringify(was) !== JSON.stringify(will)) files = next;
          try {
            await changeMount(ctx, mount.name, {
              title: newTitle.trim() || mount.name,
              mountPoint: at,
              ...(files ? { files } : {}),
            });
          } catch (e) {
            await undo().catch(() => {});
            throw e;
          }
        } else
          await changeMount(ctx, mount.name, {
            title: newTitle.trim() || mount.name,
            mountPoint: at,
          });
        return true;
      };

      const given = title !== undefined || mountPoint !== undefined || values !== undefined;
      const saved = !(form ?? !given)
        ? await save(title ?? mount.title, mountPoint ?? mount.mountPoint, values ?? {})
        : await filled(
            ctx,
            {
              title: await ctx.t("configure.title", "Configure {title}", { title: mount.title }),
              info,
              own: [
                {
                  name: "title",
                  label: await ctx.t("mount.name", "Name"),
                  value: title ?? mount.title,
                },
                {
                  name: "mountPoint",
                  label: await ctx.t("mount.place", "Path"),
                  value: `/${mountPoint ?? mount.mountPoint}`,
                  required: true,
                },
              ],
              values: Object.fromEntries(
                Object.entries({ ...before, ...values }).filter(
                  ([p]) => !passwords.some((q) => q.name === p),
                ),
              ),
              kept,
              ok: await ctx.t("configure.ok", "Save"),
            },
            (own, typed) => save(own.title ?? "", own.mountPoint ?? "", typed),
          );
      if (!saved) return cancelled;
      const result = await reconnected(ctx, mount.name);
      await tell(ctx, "saved", result);
      await offerHistories(ctx, result, form ?? !given);
      return result;
    }),
  ),

  command(
    Reconnect,
    refusing(Reconnect, async (ctx, target) => {
      const mount = mountOf(ctx, target);
      ctx.get(Access).assert(mount.root, "read", ctx);
      const result = await reconnected(ctx, mount.name);
      await tell(ctx, "connected", result);
      return result;
    }),
  ),
];
