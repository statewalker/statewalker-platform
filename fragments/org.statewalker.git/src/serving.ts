// A project's repository served to a peer as git's smart HTTP (statewalker/statewalker-root#861),
// in the runtime half: who may pull from it or push to it. The server part answers
// (./serve-work.ts). Other fragments reach it as `GitServer` (org.statewalker.file-sync's shares).

import { adapter, type CommandScope } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { GitServer, type GitServerApi, type GitServerRequest } from "./api.js";
import { accessOf, GIT_DIR, type GitProject, projectOf, serial, tellWritten } from "./project.js";
import { perform } from "./repositories.js";

const GIT_HEADERS = ["content-type", "accept", "git-protocol", "content-encoding"];

const isGits = (path: string) => path === GIT_DIR || path.startsWith(`${GIT_DIR}/`);

/**
 * Throws unless the caller may take the whole project through a pack (a pack carries whole
 * trees, and their history: per-path rules cannot hold inside one): `read`, every entry
 * visible, none hidden (`.git` aside, which git never puts in a tree); `write`, every entry
 * writable too.
 */
export async function assertWholeProject(
  scope: Pick<CommandScope, "workspace" | "caller">,
  project: GitProject,
  need: "read" | "write",
): Promise<void> {
  const access = accessOf(scope, project);
  const check = (path: string) => {
    const at = path || "itself";
    if (!access.visible(path))
      throw new AuthError(
        403,
        `${project.name} hides ${at} from its peer: a share sends the whole folder`,
      );
    if (need === "write" && !access.writable(path))
      throw new AuthError(
        403,
        `${project.name} holds ${at}, which its peer may not write: no push`,
      );
  };
  check("");
  for await (const e of project.files.list("/", { recursive: true })) {
    const path = e.path.replace(/^\/+/, "");
    if (!isGits(path)) check(path);
  }
}

/** The smart-HTTP requests answered, exactly as the handler routes them: the path is one of
 * three, and the only query is `service` on `/info/refs`. The checks below decide on what the
 * handler will run, so a crafted path (`/git-receive-pack?`, `…/..`) or query reaches nothing. */
const ROUTES: Record<string, { method: string; services?: string[] }> = {
  "/info/refs": { method: "GET", services: ["git-upload-pack", "git-receive-pack"] },
  "/git-upload-pack": { method: "POST" },
  "/git-receive-pack": { method: "POST" },
};

function routeOf(request: GitServerRequest) {
  const path = String(request.path ?? "");
  const route = Object.hasOwn(ROUTES, path) ? ROUTES[path] : undefined;
  const keys = Object.keys(request.query ?? {});
  // the service as the handler will read it: a string, or none (an array or object is no service)
  const raw = request.query?.service;
  const service = typeof raw === "string" ? raw : undefined;
  const known =
    route &&
    String(request.method).toUpperCase() === route.method &&
    (route.services
      ? keys.length === 1 &&
        keys[0] === "service" &&
        service !== undefined &&
        route.services.includes(service)
      : keys.length === 0);
  if (!known) throw new AuthError(404, `Not a request a share answers: ${request.method} ${path}`);
  return {
    method: route.method,
    path,
    ...(route.services && service ? { service } : {}),
    receives: path === "/git-receive-pack" || service === "git-receive-pack",
  };
}

export const gitServer = () =>
  adapter<GitServerApi>(GitServer, ({ workspace, caller }) => {
    const scope = { workspace, caller };
    return {
      assertWhole: (name, need) => assertWholeProject(scope, projectOf(scope, name), need),
      async serve(name, request, { push }) {
        const route = routeOf(request);
        if (route.receives && !push) throw new AuthError(403, "This share is read-only");
        const project = projectOf(scope, name);
        const need = route.receives ? "write" : "read";
        const access = accessOf(scope, project);
        access.assertGit(need);
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(request.headers ?? {}))
          if (GIT_HEADERS.includes(k.toLowerCase())) headers[k] = String(v);
        const body = request.body ?? new Uint8Array();
        const parts: Uint8Array<ArrayBuffer>[] = [];
        return serial(workspace, project.root, async () => {
          await assertWholeProject(scope, project, need);
          let wrote = route.receives;
          try {
            const answer = await perform(
              project,
              "exchange",
              { ...route, headers, size: body.length },
              {
                body,
                take: (part) => void parts.push(new Uint8Array(part)),
                refuses: (path) => isGits(path) || !access.writable(path),
              },
            );
            wrote ||= answer.wrote;
            const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
            return { status: answer.status, headers: answer.headers, body: bytes };
          } finally {
            if (wrote) tellWritten(project);
          }
        });
      },
    };
  });
