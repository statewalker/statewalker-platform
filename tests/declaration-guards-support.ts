// What a fragment does against the amended declaration API's guards (tests/declaration-guards.test.ts).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** The opening of a `${ID}/…` key template, written apart so it is not one itself. */
const KEY_LITERAL = ["`$", "{ID}/"].join("");

export const FRAGMENTS = resolve(import.meta.dirname, "..", "fragments");

function sources(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : /\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

/** A Workflow named by its name, the form removed by Workflows by value (ADR
 * fragment-declaration-api, amendment of 2026-12-21; statewalker/statewalker-root#1026): a job
 * started by a name (`jobs.start("x", …)`, `jobs.start(X_FLOW, …)`) and the context's Workflows
 * by name (`workflows["x"]`, `workflows?.x`, `({ workflows })`); `bindings.workflows`, the
 * declarations, is no offence. */
const WORKFLOW_BY_NAME = [
  /\bjobs\??\.start\(\s*["'`]/,
  /\bjobs\??\.start\(\s*[A-Z][A-Z0-9_]*\s*,/,
  /(?<!bindings\??\.)\bworkflows\??\.\[/,
  /(?<!bindings\??\.)\bworkflows\?\.[A-Za-z_$]/,
  /\bctx\.workflows\.[A-Za-z_$]/,
  /\(\s*\{[^}]*\bworkflows\b[^}]*\}\s*[,)]/,
];

/** A contract test that records the Workflow names (`….map((w) => w.name)).toEqual(["…"])`):
 * a Workflow's name is its identity, stored by its jobs and running instances, so a rename must
 * fail it. */
const RECORDS_WORKFLOW_NAMES = /workflows\?\.map\(\(w\) => w\.name\)\)\.toEqual\(\[\s*"/;

/** What a fragment does against the guards, one line per offence. */
export function offences(name: string): string[] {
  const root = join(FRAGMENTS, name);
  const read = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");
  const out: string[] = [];
  if (read(join(root, "src", "api.ts")).includes(KEY_LITERAL))
    out.push(`src/api.ts: a ${KEY_LITERAL}… key literal (use declare(ID))`);
  const index = read(join(root, "src", "index.ts"));
  const definition = index.slice(index.indexOf("defineFragment("));
  if (/^\s*version:/m.test(definition)) out.push("src/index.ts: `version` in defineFragment");
  for (const file of sources(join(root, "src")).concat(sources(join(root, "client")))) {
    if (file.endsWith(join("src", "server.ts"))) continue;
    for (const m of read(file).matchAll(/^import\s+(type\s+)?[^;]*?from\s+"([^"]+)"/gms))
      if (!m[1] && /(^\.\.?\/)(.*\/)?server(\.js)?$/.test(m[2] ?? ""))
        out.push(`${file.slice(root.length + 1)}: a value import of ${m[2]}`);
  }
  for (const file of sources(join(root, "src")).concat(sources(join(root, "tests")))) {
    const text = read(file);
    if (WORKFLOW_BY_NAME.some((re) => re.test(text)))
      out.push(
        `${file.slice(root.length + 1)}: a Workflow by its name (start it by value, workflowOf)`,
      );
  }
  if (/\bworkflows:\s*\{/.test(read(join(root, "src", "server.ts"))))
    if (!RECORDS_WORKFLOW_NAMES.test(read(join(root, "tests", "contract.test.ts"))))
      out.push("tests/contract.test.ts: does not record the Workflow names");
  const dts = read(join(root, "dist", "api.d.ts"));
  if (/from\s+"(valibot|zod|@valibot\/[^"]+|@sinclair\/typebox|arktype)"/.test(dts))
    out.push("dist/api.d.ts: names a schema library");
  if (/:\s*any\b/.test(dts)) out.push("dist/api.d.ts: an `any` type");
  return out;
}
