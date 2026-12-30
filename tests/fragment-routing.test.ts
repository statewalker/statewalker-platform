// A fragment instance is reached only through its app runtime (statewalker/statewalker-root#736,
// #732): one Durable Object per pair of app runtime and fragment, named
// "<app runtime>/<fragment id>", and HTTP reaches it only under the runtime's prefix,
// /runtimes/<user>/<name>/fragments/<id>/<path>, through the runtime's `forward`. The old model,
// one Durable Object per fragment addressed by the fragment's own id (`getByName(<id>)`, a
// `/fragments/<id>/` route of its own), stays gone:
//
// - no package, fragment or application's code (its tests' stubs and fixtures aside) calls `getByName` with a bare fragment id, and a
//   fragment-instance namespace (`FRAGMENT`, a fragment Worker's `INSTANCE`, a Workflow's
//   `fragments`) is only ever asked for "<app runtime>/<fragment id>";
// - no code but the edge matches a `fragments` path segment, and the edge only under a runtime's
//   prefix (its own tests send the old routes and see a 404 that reaches no instance:
//   packages/core.host/tests/edge/edge.test.ts).

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the planted and kept examples are source text
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const PARENTS = ["packages", "fragments", "apps"];
const SOURCE = /\.(ts|tsx|mts|js|mjs)$/;

/** The sources git keeps (never a build's output) of the packages, fragments and applications. */
const sources = () =>
  execFileSync("git", ["ls-files", "-z", ...PARENTS], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((path) => SOURCE.test(path) && !path.endsWith(".d.ts"));

/** Each `<receiver>.getByName(…)` and `<receiver>.idFromName(…)` call in `text`: its receiver,
 * method, argument and line. */
function namedCalls(text: string) {
  const out: { receiver: string; method: string; arg: string; line: number }[] = [];
  const re = /([\w$\]).?!]*)\s*\.(getByName|idFromName)\s*\(/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < text.length && depth; i++) {
      if (text[i] === "(") depth++;
      else if (text[i] === ")") depth--;
    }
    // a chain broken over lines (`runtimes\n  ?.getByName`): its receiver is before the break
    const head = text.slice(Math.max(0, m.index - 200), m.index + (m[1] ?? "").length);
    out.push({
      receiver: /[\w$\]).?!]*$/.exec(head.replace(/\s+(?=[?.])/g, ""))?.[0] ?? "",
      method: m[2] ?? "",
      arg: text.slice(re.lastIndex, i - 1).trim(),
      line: text.slice(0, m.index).split("\n").length,
    });
  }
  return out;
}

/** An argument that is a fragment's own id: a string or a template with no "/", or a name that
 * holds an id (`id`, `ID`, `fragmentId`, `fragment`, `f.id`, `MARKDOWN_ID`). */
function isBareId(arg: string): boolean {
  const literal = /^(["'`])(.*)\1$/s.exec(arg);
  if (literal) return !(literal[2] ?? "").includes("/");
  return /^[\w$.?!]*?(\bid|\bID|_ID|\bfragmentId|\bfragment|\bfragmentID)$/.test(arg);
}

/** A namespace of fragment instances: the runtime's `FRAGMENT`, a fragment Worker's `INSTANCE`,
 * a Workflow's `fragments`. */
const FRAGMENT_NAMESPACE = /(^|\.)(FRAGMENT|INSTANCE|fragments)$/;

/** The platform's namespaces (the app runtime's `RUNTIME`, `FRAGMENT` and `PROFILE`, the host's
 * archive store `STORE` (statewalker-root#980, its one object named by `STORE_OBJECT`), its public
 * addresses `ADDRESSES` (statewalker-root#1166, one object too, `ADDRESSES_OBJECT`), a fragment
 * Worker's `INSTANCE`, a Workflow's `fragments`, an instance's `runtimes`), or one picked by kind
 * (`env[BINDINGS[kind]]`): a namespace of its own, a fragment's binding, is the old model. */
const isPlatformNamespace = (file: string, receiver: string) =>
  /[\])]$/.test(receiver) ||
  BY_KIND[file] === receiver ||
  /^(RUNTIME|FRAGMENT|PROFILE|STORE|ADDRESSES|INSTANCE|fragments|runtimes)$/.test(
    (receiver.split(".").pop() ?? "").replace(/[?!]+$/, ""),
  );

/** A local holding a namespace picked by kind, by file. */
const BY_KIND: Record<string, string> = {
  // `disk(key)`: `runtime.env[BINDINGS[kind].binding]`, the object's SQL storage for tests
  "packages/core.host.node/src/local-host.ts": "ns",
};

/** The Durable Objects of a person's project (a Worker of its own, run by org.statewalker.workers in
 * facets of the fragment's instance): their namespace has the project's names, and reaches no
 * instance of the platform. */
const PROJECT_OBJECTS = new Set([
  "fragments/org.statewalker.workers/src/shim.ts", // the namespace as the project's code sees it
  "fragments/org.statewalker.workers/src/web-app.ts", // the template of such a project
]);

/** "<app runtime>/<fragment id>": a literal or a template with a "/" between two parts, or
 * core.sdk's `instanceName(<app runtime>, <fragment id>[, <key>])`, which names a fragment's
 * main or keyed instance (statewalker/statewalker-root#954). */
const isInstanceName = (arg: string) =>
  /^(["'`]).+\/.+\1$/s.test(arg) || /^instanceName\([^,]+,[^,]+(,[^,]+)?\)$/.test(arg);

/** Where a fragment-instance namespace takes a name it was given, and what checks it: an entry
 * here names its guard, which its own tests cover. */
const CHECKED_NAMES: Record<string, string> = {
  // the fragment Worker's entrypoint: `runtimeOf(name, fragment.id)` refuses a name that is not
  // "<app runtime>/<this fragment's id>" (tests/workers.test.ts, tests/fragment-access.test.ts)
  "packages/core.host.workerd/src/fragment-worker.ts": "INSTANCE.getByName(name)",
};

/** A path matched on a `fragments` segment outside the edge's runtime routes. */
const FRAGMENTS_ROUTE = new RegExp(
  [
    /==\s*["'`]fragments["'`]/, // root === "fragments", parts[0] == "fragments"
    /case\s*["'`]fragments["'`]/, // a switch on the segment
    /startsWith\(\s*["'`]\/fragments/,
    /\^\\?\/fragments/, // a regular expression
    /["'`]\/fragments\/\$\{/, // a template
    /["'`]\/fragments\/["'`]\s*\+/, // a concatenation
    /["'`]\/fragments\/:/, // a router's or URLPattern's pattern
  ]
    .map((r) => r.source)
    .join("|"),
);
const ROUTE_OWNERS: Record<string, RegExp> = {
  // routeOf: `head === "fragments"` on the parts after a runtime's prefix (runtimeRoute)
  "packages/core.host/src/edge/edge.ts": /head === "fragments"/,
  // the OpenAPI document's paths, relative to the runtime's prefix (its `servers`)
  "packages/core.host/src/runtime-cell.ts": /`\/fragments\/\$\{id\}\/\{path\}`/,
};

/** Every way `text`, the source at `file`, routes to a fragment instance by its own id. */
export function violations(file: string, text: string): string[] {
  const out: string[] = [];
  // a test's stubs and fixtures (a Durable Object of its own, keyed as it likes) are not routing
  if (/(^|\/)tests?\//.test(file) || /\.test\.tsx?$/.test(file)) return out;
  if (PROJECT_OBJECTS.has(file)) return out;
  for (const { receiver, method, arg, line } of namedCalls(text)) {
    const at = `${file}:${line}: ${receiver}.${method}(${arg})`;
    if (isBareId(arg)) out.push(`${at}: a fragment's own id`);
    else if (!isPlatformNamespace(file, receiver)) out.push(`${at}: a namespace of its own`);
    else if (
      FRAGMENT_NAMESPACE.test(receiver) &&
      !isInstanceName(arg) &&
      CHECKED_NAMES[file] !== `${receiver.split(".").pop()}.getByName(${arg})`
    )
      out.push(`${at}: a fragment instance not named "<app runtime>/<fragment id>"`);
  }
  text.split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line) || !FRAGMENTS_ROUTE.test(line)) return;
    if (ROUTE_OWNERS[file]?.test(line)) return;
    out.push(`${file}:${i + 1}: a fragments route outside /runtimes/<user>/<name>/`);
  });
  return out;
}

describe("a fragment instance is reached only through its app runtime (statewalker-root#736)", () => {
  it("finds the old model's routing when it is planted", () => {
    const planted = [
      'env.FRAGMENT.getByName("org.statewalker.notes")',
      "this.env.FRAGMENT.getByName(fragment.id)",
      "env.FRAGMENT.get(env.FRAGMENT.idFromName(fragment.id))",
      "env.NOTES.get(env.NOTES.idFromName(key))",
      "env.NOTES.getByName(f)",
      "env.NOTES.getByName(name)",
      'case "fragments": return stub(env, rest[0]).fetch(request);',
      'if (parts[0] == "fragments") return forwardTo(parts[1]);',
      'app.all("/fragments/:id/*", handler);',
      'new URLPattern({ pathname: "/fragments/:id/*" });',
      'fetch("/fragments/" + id + "/list");',
      "env.NOTES.getByName(ID)",
      "ns.getByName(`${fragmentId}`)",
      "this.#env.FRAGMENT.getByName(runtimeName)",
      "fragments.getByName(id)",
      'if (url.pathname.startsWith("/fragments/")) return fragmentStub(env, id).fetch(request);',
      'if (root === "fragments") return forwardTo(kind);',
      "const path = `/fragments/${id}/${rest}`;",
    ];
    for (const line of planted)
      expect(violations("packages/x/src/x.ts", line), line).toHaveLength(1);
  });

  it("keeps what the platform does: instances named <app runtime>/<fragment id>", () => {
    const kept = [
      "this.#env.FRAGMENT.getByName(`${runtimeId}/${fragmentId}`)",
      "fragments.getByName(`${appRuntime}/${fragment}`)",
      "this.env.RUNTIME.getByName(name)",
      "this.#env.PROFILE.getByName(config.owner)",
      "env[BINDINGS[kind]].getByName(name)",
      'env.FRAGMENT.getByName("alice/notes/system.files")',
      "this.#env.FRAGMENT.getByName(instanceName(runtimeId, fragmentId, key))",
      "this.#env.FRAGMENT.getByName(instanceName(config.id, id))",
      "this.#runtimes?.getByName(appRuntime)",
      "(await cells()).env[BINDINGS[kind].binding].getByName(name)",
      'input[`fragments/${fragment.id}`] = "x";',
    ];
    for (const line of kept) expect(violations("packages/x/src/x.ts", line), line).toEqual([]);
  });

  it("no package, fragment or application routes to a fragment instance by its own id", () => {
    const found: string[] = [];
    for (const path of sources())
      found.push(...violations(path, readFileSync(join(ROOT, path), "utf8")));
    expect(found).toEqual([]);
  });
});
