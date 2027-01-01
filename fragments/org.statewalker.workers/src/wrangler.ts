// What a project's `wrangler.json` asks for, as this fragment runs it, and what of it is missing here.

import { insideProject } from "@statewalker/fragment.build/api";
import { mainOf, parseWrangler } from "@statewalker/fragment.build-bundle/wrangler";

/** A Worker as it runs. */
export interface WorkerConfig {
  /** The module that is the Worker. */
  main: string;
  compatibilityDate: string;
  compatibilityFlags: string[];
  /** The Durable Object bindings, and the classes they name, each once. */
  objects: { binding: string; className: string }[];
  classes: string[];
  /** `singlePage`: a page that is not there is the `index.html`. */
  assets?: { binding?: string; directory: string; singlePage?: boolean };
  vars: Record<string, unknown>;
}

export interface Read {
  config?: WorkerConfig;
  /** Why there is no Worker to run. */
  error?: string;
  /** What it asks for that is not here. */
  missing: string[];
}

/** The date a project without one gets, and the newest there is. */
export const COMPATIBILITY = "2026-11-01";

/** The settings that change nothing here: they are wrangler's own, or a deployment's. */
const QUIET = new Set([
  ...["$schema", "name", "main", "compatibility_date", "compatibility_flags", "vars", "assets"],
  ...["durable_objects", "migrations", "observability", "dev", "account_id", "workers_dev"],
  ...["preview_urls", "minify", "keep_names", "upload_source_maps", "send_metrics", "limits"],
  ...["placement", "logpush", "env", "route", "routes", "no_bundle", "rules", "base_dir", "build"],
]);

const isName = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z_$][\w$]*$/.test(value);

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((v) => v && typeof v === "object") : [];

/** `directory` of the static files, a path in the project. */
function folderOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return insideProject(value.replace(/^(?:\.\/)+/, ""), "folder of static files");
}

/** Reads the text of a project's `wrangler.json`. */
export function readConfig(text: string): Read {
  const missing: string[] = [];
  try {
    const its = parseWrangler(text);
    const main = mainOf(its);
    // it only serves files
    if (!main)
      return { missing, ...(its.main !== undefined && { error: '"main" names no module' }) };
    const objects: WorkerConfig["objects"] = [];
    for (const { name, class_name, script_name } of records(
      (its.durable_objects as { bindings?: unknown } | undefined)?.bindings,
    )) {
      if (!isName(name) || !isName(class_name))
        return { missing, error: "A Durable Object binding needs a name and a class_name" };
      if (script_name) missing.push(`The Durable Object ${name} of another Worker`);
      else objects.push({ binding: name, className: class_name });
    }
    for (const [key, value] of Object.entries(its)) {
      const empty = !value || (Array.isArray(value) && !value.length);
      if (!QUIET.has(key) && !empty) missing.push(`"${key}"`);
    }
    const assets = (its.assets ?? {}) as Record<string, unknown>;
    const { directory, binding, not_found_handling: notFound } = assets;
    const singlePage = notFound === "single-page-application";
    if (assets.run_worker_first) missing.push('"assets.run_worker_first"');
    if (notFound === "404-page") missing.push('"assets.not_found_handling": "404-page"');
    const folder = folderOf(directory);
    const date = typeof its.compatibility_date === "string" ? its.compatibility_date : "";
    const vars = its.vars && typeof its.vars === "object" ? its.vars : {};
    return {
      missing,
      config: {
        main,
        // a date this host does not know yet would be refused
        compatibilityDate:
          /^\d{4}-\d\d-\d\d$/.test(date) && date < COMPATIBILITY ? date : COMPATIBILITY,
        compatibilityFlags: Array.isArray(its.compatibility_flags)
          ? its.compatibility_flags.map(String)
          : [],
        objects,
        classes: [...new Set(objects.map((o) => o.className))],
        ...(folder && {
          assets: {
            directory: folder,
            ...(isName(binding) && { binding }),
            ...(singlePage && { singlePage }),
          },
        }),
        vars: vars as Record<string, unknown>,
      },
    };
  } catch (e) {
    return { missing, error: String((e as Error)?.message ?? e) };
  }
}

/** The secrets of a `.dev.vars`, as wrangler reads them: `NAME=value` lines, a value in quotes or
 * not. */
export function devVars(text: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const its = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!its?.[1]) continue;
    const quoted = /^(["'`])([\s\S]*)\1/.exec(its[2] ?? "");
    vars[its[1]] = quoted ? (quoted[2] ?? "") : (its[2] ?? "").replace(/\s+#.*$/, "");
  }
  return vars;
}
