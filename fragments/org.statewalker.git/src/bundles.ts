// A project's history as one file, a git bundle, in the runtime half
// (statewalker/statewalker-platform#814): who may write or read one, where it lies, and the
// dialogs that ask. The server part makes and reads it (./bundle-work.ts); its bytes pass here a
// part at a time, straight to the file or from it, so a bundle is never held whole.

import {
  Access,
  type Ctx,
  childUri,
  command,
  fail,
  pathIn,
  shownPath,
  typedUri,
} from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import { type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { ExportBundle, GetStatus, ImportBundle, type Imported, Merge } from "./api.js";
import { projectNamed, projectOf } from "./project.js";
import { withRepo } from "./repositories.js";
import { assertWholeProject } from "./serving.js";
import { BUNDLES } from "./texts.js";

const parentOf = (uri: string) => uri.slice(0, uri.lastIndexOf("/"));
const nameOf = (uri: string) => uri.slice(uri.lastIndexOf("/") + 1);

/** The file at `uri` in its storage, which the caller may `need`. */
function fileAt(scope: Ctx, uri: string, need: "read" | "write") {
  const { mount, path } = scope.workspace.resource(uri);
  if (scope.caller) scope.workspace.require(Access).assert(uri, need, { caller: scope.caller });
  return { files: mount.require(ProjectFiles).files, path: `/${path}` };
}

/** Where a project's bundle goes when nobody says: beside its folder, or in it when it is a whole
 * storage. */
function placeOf(root: string): string {
  const inside = root.replace(/^[a-z]+:\/\/[^/]+\/?/, "");
  return inside ? `${root}.bundle` : childUri(root, `${nameOf(root)}.bundle`);
}

/** Writes a file from the parts it is given, each taken once there is room for it: under another
 * name until it is whole. */
function writing(files: FilesApi, path: string) {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const partial = `${path}.${crypto.randomUUID()}.part`;
  const reader = readable.getReader();
  async function* parts() {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        yield value;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  let failed: unknown;
  const written = files.write(partial, parts()).catch((e: unknown) => {
    failed = e;
    return reader.cancel().catch(() => {});
  });
  let size = 0;
  return {
    async take(part: Uint8Array) {
      size += part.length;
      // (what the file could not take is told instead of the closed stream)
      await writer.write(part).catch((e: unknown) => {
        throw failed ?? e;
      });
    },
    async end(): Promise<number> {
      await writer.close().catch(() => {});
      await written;
      if (failed) throw failed;
      if (!(await files.move(partial, path))) throw new Error(`${path} could not be written`);
      return size;
    },
    async drop() {
      await writer.abort().catch(() => {});
      await written;
      await files.remove(partial).catch(() => false);
    },
  };
}

const say = (scope: Ctx, key: keyof typeof BUNDLES, params?: Record<string, unknown>) =>
  scope.t(key, BUNDLES[key], params);

const userOf = (scope: Ctx) =>
  scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : undefined;

/** Asks the caller's person; undefined when they cancel. */
async function asked(
  scope: Ctx,
  ok: "bundle.export.ok" | "bundle.import.ok" | "bundle.merge.ok",
  dialog: DialogSpec,
) {
  const user = userOf(scope);
  const answer = await scope.get(Workbench).ask({
    ...(user ? { answeredBy: user } : {}),
    ...dialog,
    choices: [
      { id: "ok", label: await say(scope, ok), variant: "primary" },
      {
        id: "cancel",
        label: await say(scope, ok === "bundle.merge.ok" ? "bundle.merge.later" : "dialog.cancel"),
      },
    ],
  });
  return answer.choice === "ok" ? answer.values : undefined;
}

const tell = (scope: Ctx, text: string) => {
  const user = userOf(scope);
  scope.get(Workbench).notify("success", text, user ? { user } : {});
};

/** Tells the person what a bundle brought, and offers to merge the branch they are on when the
 * bundle's has other commits. */
async function told(scope: Ctx, project: string, its: Imported) {
  const name = shownPath(projectOf(scope, project).root);
  const names = [...its.created, ...its.updated, ...its.diverged].join(", ");
  const lines = [
    names
      ? await say(scope, "bundle.imported", { project: name, names })
      : await say(scope, "bundle.imported.none", { project: name }),
    ...(its.kept.length
      ? [await say(scope, "bundle.imported.kept", { names: its.kept.join(", ") })]
      : []),
  ];
  tell(scope, lines.join(". "));
  if (!its.diverged.length) return;
  const { branch } = await scope.runtime.run(GetStatus, { project });
  const theirs = its.diverged.find((d) => branch && d === `bundle/${branch}`);
  if (!theirs) return;
  const merges = await asked(scope, "bundle.merge.ok", {
    title: await say(scope, "bundle.merge.title", { name: theirs, branch }),
    message: await say(scope, "bundle.merge.message", { name: theirs, branch }),
  });
  if (merges) await scope.runtime.run(Merge, { project, name: theirs });
}

export const bundleCommands = () => [
  command(ExportBundle, async (scope, input) => {
    const { branch, ask } = input;
    const project = await projectNamed(scope, input.project);
    const at = projectOf(scope, project);
    let { file = placeOf(at.root), since, overwrite } = input;
    if (ask) {
      const values = await asked(scope, "bundle.export.ok", {
        title: await say(scope, "bundle.export.title", { project: shownPath(at.root) }),
        message: await say(scope, "bundle.export.message"),
        inputs: [
          {
            name: "file",
            label: await say(scope, "bundle.export.file"),
            value: shownPath(file),
            required: true,
          },
          {
            name: "since",
            label: await say(scope, "bundle.export.since"),
            value: since ?? "",
            help: await say(scope, "bundle.export.sinceHelp"),
          },
          {
            name: "overwrite",
            label: await say(scope, "bundle.export.overwrite"),
            type: "checkbox",
            value: !!overwrite,
          },
        ],
      });
      if (!values) return {};
      file = typedUri(String(values.file ?? ""));
      since = String(values.since ?? "").trim() || undefined;
      overwrite = values.overwrite === true;
    }
    const to = fileAt(scope, file, "write");
    // a bundle holds whole trees and their history: only for who sees the whole project
    const size = await withRepo(scope, project, "read", async (repo) => {
      await assertWholeProject(scope, at, "read");
      const there = await to.files.stats(to.path);
      if (there && (there.kind !== "file" || !overwrite))
        fail(ExportBundle, "file-exists", { file: shownPath(file) });
      const out = writing(to.files, to.path);
      try {
        await repo.run(
          "exportBundle",
          { ...(since ? { since } : {}), ...(branch ? { branch } : {}) },
          { take: out.take },
        );
        return await out.end();
      } catch (e) {
        await out.drop();
        throw e;
      }
    });
    scope.workspace.changed(file);
    if (ask) tell(scope, await say(scope, "bundle.exported", { file: shownPath(file) }));
    return { file, size };
  }),
  command(ImportBundle, async (scope, input) => {
    let { file } = input;
    let project = input.project && (await projectNamed(scope, input.project));
    if (input.ask) {
      const into =
        project === undefined
          ? file && `${parentOf(file)}/${nameOf(file).replace(/\.bundle$/i, "")}`
          : projectOf(scope, project).root;
      const values = await asked(scope, "bundle.import.ok", {
        title: await say(scope, "bundle.import.title"),
        message: await say(scope, "bundle.import.message"),
        inputs: [
          {
            name: "file",
            label: await say(scope, "bundle.import.file"),
            value: file ? shownPath(file) : "",
            required: true,
          },
          {
            name: "project",
            label: await say(scope, "bundle.import.into"),
            value: into ? shownPath(into) : "",
            required: true,
          },
        ],
      });
      if (!values) return {};
      file = typedUri(String(values.file ?? ""));
      project = typedUri(String(values.project ?? "")).replace(/\/+$/, "");
    }
    if (!project || !file) throw new Error("An import needs a project and a bundle's file");
    const uri = file;
    const from = fileAt(scope, uri, "read");
    if ((await from.files.stats(from.path))?.kind !== "file")
      fail(ImportBundle, "no-bundle", { file: shownPath(uri) });
    const at = pathIn(projectOf(scope, project).root, uri);
    const imported = await withRepo(scope, project, "tree", (repo) =>
      repo.run(
        "importBundle",
        { file: shownPath(uri), ...(at ? { at } : {}) },
        {
          bundle: async (start, length) => {
            const chunks: Uint8Array<ArrayBuffer>[] = [];
            for await (const chunk of from.files.read(from.path, { start, length }))
              chunks.push(new Uint8Array(chunk));
            return new Uint8Array(await new Blob(chunks).arrayBuffer());
          },
        },
      ),
    );
    if (input.ask) await told(scope, project, imported);
    return { imported };
  }),
];
