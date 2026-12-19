// The runs' open requests as their addressees' views, announced by a notification
// (statewalker/statewalker-root#788; ADR fsm-process-engine-as-fragment, point 6: "engine requests
// are durable form data, answered on the run's state views, opened as workbench views and
// announced by a Workbench notification"). Its runtime half's `start`:
//
//   addressee   a run's owner (engine.ts `addressedTo`): only they, or an admin, see and answer
//               its requests; an agent acts as its user, never as more.
//   views       each open request is a view of its addressee's (`request`, views.ts), opened as it
//               opens and closed once it is answered (by anyone, anywhere): the runtime's view hub
//               keeps it, so a page that connects again, even after the runtime slept, gets it
//               back. An admin opens one from the runs or the run (`open-request`).
//   notify      the addressee is told once per request (`Workbench.notify`, theirs alone), with a
//               button that opens it; the instance keeps which requests were told, so a request is
//               told once whether the runtime half hears of it after an act or a timer.
//   when        after every act (views.ts `refresh`), at the runtime's start, and when the instance
//               says its runs moved by themselves (its alarm: `RUNS_MOVED`), which wakes the
//               runtime: a request a timer opens is told with nobody acting on the runtime, and a
//               run a timer ends tells its starter (jobs.ts; statewalker-platform#454).
//
// Beside statewalker-platform#149 (`ask-user` on shared views, the Workbench's dialogs): those are
// ephemeral questions of a call in progress, answered on the page that waits; an engine request is
// the run's durable form data, kept by the engine until it is answered, and it is answered here.

import { Access, type CommandScope, Views, type Workspace } from "@statewalker/core.kernel";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, OpenRequestView, REQUEST_TYPE, runUri, viewPrefixes } from "./api.js";
import { serverOf } from "./link.js";
import type { AddressedRequest, Link } from "./server.js";
import { RUNS_MOVED } from "./server.js";
import { type RequestRef, refresh, textsOf, viewIds } from "./views.js";

/** What brings the request views in line, per workspace (views.ts `refresh` calls it). */
const syncs = new WeakMap<Workspace, () => Promise<void>>();

/** The runs of `workspace` changed: their requests' views and notifications follow. */
export function requestsChanged(workspace: Workspace): Promise<void> {
  return syncs.get(workspace)?.() ?? Promise.resolve();
}

const same = (q: AddressedRequest, p: Partial<RequestRef>) =>
  q.run === p.run && q.instance === p.instance && q.key === p.key;

/** Opens each open request's view for its addressee, closes those answered, and tells each
 * addressee of their new requests. */
async function sync(f: Link, workspace: Workspace) {
  const { open, fresh } = await (await serverOf(f, workspace)).requests();
  const views = workspace.require(Views);
  const access = workspace.registry.has(Access.id) ? workspace.require(Access) : undefined;
  /** Whether a rule hides the request's run from its addressee. */
  const hidden = (q: AddressedRequest) =>
    access?.ofMember?.(q.owner)?.(runUri(q.process, q.run)) === "hidden";
  for (const q of open) {
    if (hidden(q)) continue;
    const params: RequestRef = { run: q.run, key: q.key, instance: q.instance };
    await views
      .open({
        id: viewIds.request(q.owner, q.run, q.instance, q.key),
        type: REQUEST_TYPE,
        params: { ...params, user: q.owner },
      })
      .catch((e) => console.error(`${ID}: a request's view did not open:`, e));
  }
  for (const id of await views.list()) {
    if (!id.startsWith(viewPrefixes.request)) continue;
    const params = (await views.get(id))?.params as Partial<RequestRef> | undefined;
    if (params && !open.some((q) => same(q, params))) views.close(id);
  }
  const workbench = workspace.get(Workbench);
  if (!workbench || !fresh.length) return;
  const t = await textsOf(workspace);
  for (const q of fresh) {
    if (hidden(q)) continue;
    workbench.notify(
      "info",
      t("notify.request", "{process} {run} asks: {message}", {
        process: q.process,
        run: q.run,
        message: q.message,
      }),
      {
        user: q.owner,
        actions: [
          {
            label: t("notify.open", "Open"),
            command: OpenRequestView.id,
            args: { run: q.run, key: q.key, instance: q.instance },
          },
        ],
      },
    );
  }
}

/** The runs' requests as their addressees' views and notifications: its runtime half's `start`. */
export function startRequests(scope: CommandScope, f: Link): () => void {
  const { workspace } = scope;
  // one sync at a time, each reading the requests when its turn comes
  let syncing = Promise.resolve();
  const next = () => {
    syncing = syncing
      .then(() => sync(f, workspace))
      .catch((e) => console.error(`${ID}: its requests were not brought in line:`, e));
    return syncing;
  };
  syncs.set(workspace, next);
  const off = f.on((event) => {
    if ((event as { type?: string } | undefined)?.type === RUNS_MOVED.type) void refresh(workspace);
  });
  void next();
  return () => {
    off();
    syncs.delete(workspace);
  };
}
