// Tables that follow their files with nobody asking ("update": "auto"), where an administrator allows
// it: a change starts the job (fill.ts) that reads what is missing, once it rested. It works as the
// runtime: a file is read only when all who may read the tables may read it, and the tokens are
// counted against what the administrator allows.

import { Jobs, plainUri, type Workspace, within } from "@statewalker/core.sdk";
import { chosen } from "@statewalker/core.sdk/access";
import type { Problem } from "@statewalker/fragment.build/api";
import { SUFFIX as COLLECTION } from "@statewalker/fragment.collections/api";
import { pathOf } from "@statewalker/fragment.sql-tables/sources";
import { FileContent, ProjectChanges } from "@statewalker/system.files/api";
import { type Definition, ExtractionsChanged, type Followed, ID, Store, SUFFIX } from "./api.js";
import { lineOf } from "./definition.js";
import {
  agreedOf,
  allowanceOf,
  definitionAt,
  fitsIn,
  folderOf,
  missingOf,
  modelOf,
  planOf,
  printOf,
  readFiles,
  type Scope,
  tell,
} from "./fill.js";
import { sayIn } from "./texts.js";

/** How soon a change is looked at, and how long after the last look the tables are looked at anyway: a
 * storage changed from outside tells nobody, and what stopped an update may be over (ms). */
export const FOLLOWS = { lookMs: 1000, againMs: 3_600_000 };

/** The job that fills the tables of `uri` now, whoever started it: two would write the same files. */
export async function jobOf(ws: Workspace, uri: string): Promise<string | undefined> {
  if (!ws.registry.has(Jobs.id)) return undefined;
  const all = await ws.requireFor(Jobs, undefined).list({});
  return all.find((j) => j.fragment === ID && j.ended === undefined && j.resources?.includes(uri))
    ?.id;
}

const store = (ws: Workspace) => ws.requireFor(Store, undefined);

/** Starts the job of an update when there is something to do. */
async function look(scope: Scope, uri: string): Promise<void> {
  const { workspace: ws } = scope;
  const own = (await store(ws).followed())[uri];
  if (own?.tokens === undefined) return;
  // the permission was for this file: another one in its place needs one of its own
  if (!(await ws.resource(uri).require(FileContent).exists()))
    return void (await store(ws).drop([uri]));
  // it is looked at again when that one ends
  if (await jobOf(ws, uri)) return;
  await store(ws).note(uri, { changed: null, looked: Date.now() });
  const read = await definitionAt(scope, uri);
  if (!read || read.problems || read.definition.update !== "auto") return;
  const { definition } = read;
  // whoever writes the definition may be held to fewer files than the updates read, or add a database
  if (own.agreed !== agreedOf(definition)) return tell(scope, uri, "problems");
  const plan = await planOf(scope, uri, definition);
  // it is looked at again within the hour
  if (plan.unreachable.length) return;
  const missing = await missingOf(scope, plan);
  const may = fitsIn(missing, allowanceOf(own)) && (await modelOf(ws));
  // with nothing to read, a file that went still changes the tables
  if (!may && !plan.found?.untested && (!own.written || printOf(plan) === own.written))
    return tell(scope, uri, "problems");
  const say = await sayIn(ws);
  const name = definition.title ?? plainUri(folderOf(uri)).split("/").pop() ?? "";
  // somebody may have started one while the files were looked at
  if (await jobOf(ws, uri)) return void (await store(ws).note(uri, { changed: true }));
  const job = await store(ws).start(say("job.fill", { name }), {
    definition: uri,
    auto: true,
    agreed: own.agreed,
  });
  await store(ws).note(uri, { job });
  tell(scope, uri);
}

/** Whether a changed address can change what the definition at `uri` reads. */
async function concerns(scope: Scope, uri: string, changed: readonly string[]): Promise<boolean> {
  const at = plainUri(uri);
  if (changed.includes(at)) return true;
  const folder = plainUri(folderOf(uri));
  const others = changed.filter(
    (one) => !within(one, folder) && !one.endsWith(SUFFIX) && !one.endsWith(COLLECTION),
  );
  if (!others.length) return false;
  const read = await definitionAt(scope, uri).catch(() => undefined);
  const files = read && !read.problems ? read.definition.files : [];
  // a folder was moved or deleted, with what it holds
  return others.some((one) => !/\.[^./]+$/.test(one) || chosen(files, pathOf(one)));
}

/** Follows the files of the definitions that may; answers what stops that. */
export function follow(scope: Scope): () => void {
  const { workspace: ws } = scope;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** One look at a time for each: two at once would each start a job. */
  const looks = new Map<string, Promise<void>>();
  let over = false;
  const failed = (e: unknown) => {
    if (!over) console.error(`${ID}: a change was not followed:`, e);
  };
  const lookIn = (uri: string, ms: number) => {
    clearTimeout(timers.get(uri));
    if (over) return;
    const timer = setTimeout(async () => {
      lookIn(uri, FOLLOWS.againMs);
      const next = (looks.get(uri) ?? Promise.resolve()).then(() =>
        over ? undefined : look(scope, uri).catch(failed),
      );
      looks.set(uri, next);
      await next;
    }, ms);
    // it keeps no process awake
    (timer as { unref?: () => void }).unref?.();
    timers.set(uri, timer);
  };
  const allowed = async () =>
    Object.entries(await store(ws).followed()).filter(([, f]) => f.tokens !== undefined);
  const heard = async (uris: string[]) => {
    for (const [uri, { changed, tokens }] of Object.entries(await store(ws).followed())) {
      if (uris.includes(plainUri(uri))) tell(scope, uri, "problems");
      if (tokens === undefined || !(await concerns(scope, uri, uris))) continue;
      // a runtime that sleeps before it looked does when it wakes
      if (!changed) await store(ws).note(uri, { changed: true });
      lookIn(uri, FOLLOWS.lookMs);
    }
  };
  /** Looks at those that wait for it, now or when their hour is over. */
  const awake = async () => {
    for (const [uri, { changed, looked = 0 }] of await allowed())
      lookIn(
        uri,
        changed ? FOLLOWS.lookMs : Math.max(FOLLOWS.lookMs, looked + FOLLOWS.againMs - Date.now()),
      );
  };
  const offs = [
    // one was allowed just now
    ws.onPublish((change, payload) => {
      if (change !== ExtractionsChanged.id) return;
      const { definition: uri } = payload as { definition: string };
      void store(ws)
        .followed()
        .then((all) => {
          if (all[uri]?.changed && all[uri].tokens !== undefined) lookIn(uri, FOLLOWS.lookMs);
        })
        .catch(failed);
    }),
  ];
  if (ws.registry.has(ProjectChanges.id))
    offs.push(
      ws
        .requireFor(ProjectChanges, undefined)
        .subscribe(({ uris }) => void heard(uris.map(plainUri)).catch(failed)),
    );
  if (ws.registry.has(Jobs.id))
    offs.push(
      ws.requireFor(Jobs, undefined).onChange(({ job, ended }) => {
        if (!ended || job.fragment !== ID) return;
        void (async () => {
          for (const [uri, f] of await allowed()) {
            if (!job.resources?.includes(uri)) continue;
            // one that was cancelled told nobody
            if (f.job === job.id) await store(ws).note(uri, { job: null });
            if (f.changed) lookIn(uri, FOLLOWS.lookMs);
            tell(scope, uri);
          }
        })().catch(failed);
      }),
    );
  void awake().catch(failed);
  return () => {
    over = true;
    for (const timer of timers.values()) clearTimeout(timer);
    for (const off of offs) off();
  };
}

/** How the updates of a definition stand; undefined for one that neither asks for them nor may. */
export async function autoOf(
  scope: Scope,
  uri: string,
  definition: Definition,
  missing: Parameters<typeof fitsIn>[0],
) {
  const own: Followed | undefined = (await store(scope.workspace).followed())[uri];
  const { tokens, used } = allowanceOf(own);
  const asked = definition.update === "auto";
  if (!asked && tokens === undefined) return undefined;
  const waits =
    tokens === undefined
      ? ("permission" as const)
      : own?.agreed !== agreedOf(definition)
        ? ("run" as const)
        : !missing.length
          ? undefined
          : !fitsIn(missing, { tokens, used })
            ? ("limit" as const)
            : (await modelOf(scope.workspace))
              ? undefined
              : ("model" as const);
  return {
    asked,
    ...(tokens === undefined ? {} : { tokens }),
    used,
    ...(waits ? { waits } : {}),
    ...(own?.stopped ? { stopped: own.stopped } : {}),
  };
}

/** What is wrong with the definitions of a project that were used, each told at its file: how many
 * files fail, never which, as not all who read the definition may read those. */
export async function problemsOf(scope: Scope, project: string): Promise<Problem[]> {
  const { workspace: ws } = scope;
  const say = await sayIn(ws);
  const at = plainUri(project).replace(/\/+$/, "");
  const all = new Set([...(await store(ws).used()), ...Object.keys(await store(ws).followed())]);
  const problems: Problem[] = [];
  for (const uri of all) {
    if (uri.includes("#") || !within(plainUri(uri), at)) continue;
    if (plainUri(ws.projectOf(uri)?.root ?? ws.resource(uri).mount.root).replace(/\/+$/, "") !== at)
      continue;
    const add = (severity: Problem["severity"], message: string) =>
      problems.push({
        builder: ID,
        path: plainUri(uri).slice(at.length + 1),
        severity,
        message,
      });
    try {
      const read = await definitionAt(scope, uri);
      if (!read) continue;
      if (read.problems) {
        for (const p of read.problems) add("error", lineOf(p, read.given));
        continue;
      }
      const plan = await planOf(scope, uri, read.definition);
      const files = await readFiles(scope, plan, uri);
      const count = files.filter((f) => f.state === "failed" || f.state === "partly").length;
      if (count) add("warning", say("problem.files", { count }));
      const unsent = (await store(ws).followed())[uri]?.unsent;
      if (read.definition.to !== undefined && unsent)
        add("error", say("problem.unsent", { name: read.definition.to, why: unsent }));
      const auto = await autoOf(scope, uri, read.definition, await missingOf(scope, plan));
      if (auto?.waits && auto.asked) add("warning", say(`problem.${auto.waits}`));
      else if (auto?.stopped && auto.stopped !== unsent)
        add("error", say("problem.stopped", { why: auto.stopped }));
    } catch (e) {
      add("error", e instanceof Error ? e.message : String(e));
    }
  }
  return problems;
}
