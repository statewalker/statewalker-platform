// Every fragment server half moves to `serveFragment` (statewalker/statewalker-root#736, spec #732):
// its instances are `<app runtime>/<fragment id>`, reached only by the host through the fragment's
// entrypoint, never by a Durable Object of its own at `getByName(<fragment id>)`.
//
// The move is not done in one step, so this test is a ratchet: the lists below name the halves
// still waiting, and the test fails when a list names one too many as well as one too few. Remove
// a half from a list when it moves; when both lists are empty, so is this ratchet's exception.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");

/**
 * The halves that speak HTTP rather than methods (Lunora's RPC and WebSocket, the model proxy, S3's
 * FilesApi over HTTP): no `serveFragment` entrypoint until statewalker/statewalker-root#813 decides
 * how they are reached under an app runtime.
 */
const NOT_YET_SERVED = [
  "apps/assistant/fragments/model-proxy/server/index.js",
  "apps/files/fragments/s3/server/index.js",
  "apps/notes/fragments/lunora-todos/server/index.js",
];

/**
 * The halves that still route `/fragments/<id>/…` to their own object at `getByName(<id>)`: the
 * legacy apps' clients (app-shell.browser) call them there. They go when those clients stop doing
 * so: when the apps are retired or moved onto the platform model (statewalker/statewalker-root#760,
 * #763), not with #739, which attaches only the platform-model prototype's client.
 */
const STILL_ROUTED_BY_ID = [
  "apps/assistant/fragments/model-proxy/server/index.js",
  "apps/assistant/fragments/tally/server/index.js",
  "apps/files/fragments/s3/server/index.js",
  "apps/notes/fragments/lunora-todos/server/index.js",
  "apps/notes/fragments/notes-export/server/index.js",
  "apps/notes/fragments/notes/server/index.js",
  "apps/template/fragments/hello/server/index.js",
  "fragments/system.tasks/server/index.js",
];

/** Every fragment's server half: `<fragment>/server/index.js` under apps/<app>/fragments/ and fragments/. */
function serverHalves(): string[] {
  const roots = [
    join(ROOT, "fragments"),
    ...readdirSync(join(ROOT, "apps"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => join(ROOT, "apps", e.name, "fragments")),
  ];
  return roots
    .filter((dir) => existsSync(dir))
    .flatMap((dir) =>
      readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => join(dir, e.name, "server", "index.js")),
    )
    .filter((file) => existsSync(file))
    .map((file) => relative(ROOT, file).split("\\").join("/"))
    .sort();
}

/** The half routes by its own id: `getByName(ID)`, or `getByName("<its id>")`. */
function routesByOwnId(text: string): boolean {
  const id = /\bconst ID = "([^"]+)"/.exec(text)?.[1];
  if (/\.getByName\(\s*ID\s*\)/.test(text)) return true;
  return id !== undefined && text.includes(`getByName("${id}")`);
}

describe("fragment server halves on serveFragment", () => {
  const halves = serverHalves();

  it("finds the server halves", () => {
    expect(halves.length).toBeGreaterThanOrEqual(STILL_ROUTED_BY_ID.length);
  });

  it("export a serveFragment entrypoint, but those waiting on #813", () => {
    const missing = halves.filter((file) => {
      const text = readFileSync(join(ROOT, file), "utf8");
      return !/export const \w+ = serveFragment\(/.test(text);
    });
    expect(missing).toEqual([...NOT_YET_SERVED].sort());
  });

  it("route to no object of their own id, but those the legacy clients still call", () => {
    const routed = halves.filter((file) => routesByOwnId(readFileSync(join(ROOT, file), "utf8")));
    expect(routed).toEqual([...STILL_ROUTED_BY_ID].sort());
  });
});
