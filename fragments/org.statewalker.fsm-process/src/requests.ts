// The runs' open requests as their addressees' views, announced by a notification
// (statewalker/statewalker-root#788; ADR fsm-process-engine-as-fragment, point 6: "engine requests
// are durable form data, answered on the run's state views, opened as workbench views and
// announced by a Workbench notification"). Its runtime half's `start`:
//
//   addressee   the person a request names (its form's `to`), or its run's owner (grants.ts
//               `addressedTo`): only they, or an admin, see and answer it; an agent acts as its user, never as more.
//   views       each open request is a view of its addressee's (`request`, views.ts), opened as it
//               opens and closed once it is answered (by anyone, anywhere): the runtime's view hub
//               keeps it, so a page that connects again, even after the runtime slept, gets it
//               back. An admin opens one from the runs or the run (`open-request`).
//   notify      the addressee is told once per request (`Workbench.notify`, theirs alone), with a
//               button that opens it: in the bell, since its view opens by itself (the setting
//               `notify` makes it a toast), and taken back once it is answered; of one whose run is
//               cancelled before, they are told that; the instance keeps which requests were told, so a request is
//               told once whether the runtime half hears of it after an act or a timer.
//   when        after every act and when the instance says its runs moved by themselves (its
//               alarm), each announced as `RunsChanged`, and at the runtime's start; the alarm
//               wakes the runtime: a request a timer opens is told with nobody acting on the runtime, and a
//               run a timer ends tells its starter (jobs.ts; statewalker-platform#454).
//
// Beside statewalker-platform#149 (`ask-user` on shared views, the Workbench's dialogs): those are
// ephemeral questions of a call in progress, answered on the page that waits; an engine request is
// the run's durable form data, kept by the engine until it is answered, and it is answered here.

import { Access, type Ctx, Views } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  type AddressedRequest,
  Engine,
  ID,
  OpenRequestView,
  REQUEST_TYPE,
  RunsChanged,
  runUri,
  viewPrefixes,
} from "./api.js";
import { type RequestRef, viewIds } from "./views.js";

const same = (q: AddressedRequest, p: Partial<RequestRef>) =>
  q.run === p.run && q.instance === p.instance && q.key === p.key;

/** What a request's notification is about: it is taken back once the request is answered. */
const noteKey = (q: Partial<RequestRef>) => `${ID}/${q.run}/${q.instance}/${q.key}`;

/** Opens each open request's view for its addressee, closes those answered, and tells each
 * addressee of their new requests. */
async function sync(scope: Ctx, told: Map<string, AddressedRequest>) {
  const { workspace } = scope;
  // the runtime's own work: its own adapter and the runtime's views, as the runtime
  const { open, fresh } = await scope.get(Engine).requests();
  const views = workspace.require(Views);
  const access = workspace.registry.has(Access.id) ? workspace.require(Access) : undefined;
  /** Whether a rule hides the request's run from its addressee. */
  const hidden = (q: AddressedRequest) =>
    access?.ofMember?.(q.to)?.(runUri(q.process, q.run)) === "hidden";
  for (const q of open) {
    if (hidden(q)) continue;
    const params: RequestRef = { run: q.run, key: q.key, instance: q.instance };
    await views
      .open({
        id: viewIds.request(q.to, q.run, q.instance, q.key),
        type: REQUEST_TYPE,
        params: { ...params, user: q.to },
      })
      .catch((e) => console.error(`${ID}: a request's view did not open:`, e));
  }
  const workbench = workspace.get(Workbench);
  for (const id of await views.list()) {
    if (!id.startsWith(viewPrefixes.request)) continue;
    const params = (await views.get(id))?.params as Partial<RequestRef> | undefined;
    if (params && !open.some((q) => same(q, params))) views.close(id);
  }
  // what a notification told of is over: it goes from the bell
  const waiting = new Set(open.map(noteKey));
  const over = [...told].filter(([key]) => !waiting.has(key));
  for (const [key, q] of over) {
    told.delete(key);
    workbench?.withdraw(key, q.to);
  }
  if (!workbench || !(fresh.length || over.length)) return;
  const t = await workspace.require(L10n).translator(ID);
  for (const [key, q] of over) {
    // who started the run is told how it ended (jobs.ts)
    if (q.to === q.owner || hidden(q)) continue;
    const run = await scope
      .get(Engine)
      .jobRun({ user: "", level: "admin" }, q.run, Number.MAX_SAFE_INTEGER)
      .catch(() => undefined);
    // it went before they answered: without a word they could not tell what became of it
    if (run?.status !== "cancelled" && run?.status !== "terminated") continue;
    workbench.notify(
      "info",
      t("notify.over", "{process} {run} was cancelled, and no longer asks you: {message}", {
        process: q.process,
        run: q.run,
        message: q.message,
      }),
      { user: q.to, key, setting: `${ID}/notify` },
    );
  }
  for (const q of fresh) {
    if (hidden(q)) continue;
    told.set(noteKey(q), q);
    workbench.notify(
      "info",
      t("notify.request", "{process} {run} asks: {message}", {
        process: q.process,
        run: q.run,
        message: q.message,
      }),
      {
        user: q.to,
        key: noteKey(q),
        setting: `${ID}/notify`,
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
export function startRequests(scope: Ctx): () => void {
  const { workspace } = scope;
  // one sync at a time, each reading the requests when its turn comes
  let syncing = Promise.resolve();
  // the notifications sent and not taken back, by their key: of what (kept, as they are, in memory)
  const told = new Map<string, AddressedRequest>();
  const next = () => {
    syncing = syncing
      .then(() => sync(scope, told))
      .catch((e) => console.error(`${ID}: its requests were not brought in line:`, e));
    return syncing;
  };
  // the runs moved (an act, a timer): their requests' views and notifications follow
  const off = workspace.onPublish((change) => {
    if (change === RunsChanged.id) void next();
  });
  void next();
  return off;
}
