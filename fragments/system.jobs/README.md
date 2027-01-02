# @statewalker/system.jobs

Lets people and agents follow and stop the long work fragments run in the background: each member sees the jobs they started (an admin sees all of them), with their progress, their log and their result, and can cancel them; when a job ends, its starter is notified. A fragment starts a job by running one of its Workflows through `ctx.jobs`; this fragment gives the app runtime's jobs their commands and their views.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.jobs/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `list` | Jobs | read | agent, mcp |
| `get` | Job | read | agent, mcp |
| `cancel` | Cancel job | read | agent, mcp |
| `show` | Jobs | read |  |
| `open` | Job | read |  |

**View types**

`system.jobs/jobs`, `system.jobs/job`

**Menu items and keys**

- View: Jobs (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-progress` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `system.jobs/notify` | `"toast"` | A job you started fails or is cancelled (choice, group `notifications`) |
| `system.jobs/notify-done` | `"bell"` | A job you started is done (choice, group `notifications`) |

**Halves**

- Client half (`../client/client.tsx`): the components `JobsList`, `JobView`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter), `runtime/jobs` (adapter)
<!-- provides:end -->

- A job is a fragment's Workflow (Cloudflare's `WorkflowEntrypoint`, declared by its server part, `defineServer(methods, { workflows })`) that the server part starts with `ctx.jobs.start(Flow, { title, params })`: the app runtime records it in its job index (its fragment, starter, agent mark, title and status) and answers its id at once. Inside the run, `this.env.job` reports progress (`job.progress({ done, total })`) and log lines (`job.log(text)`), kept in the fragment's own instance, and holds the abort signal of a cancel (`job.signal`). The contract is `@statewalker/core.sdk`'s (`Jobs`, `JobInfo`, `JobDetail`); the index is the runtime's `Jobs` adapter (`@statewalker/core.host`).
- `ListJobs` answers the jobs the caller sees, newest first; `GetJob` (`job`, `since?`) a job's status, progress, its log lines after stamp `since` (all of them without), and its result once complete: a page that reloads, or an agent that polls, catches up from the last stamp it read. `CancelJob` (`job`) cancels it: a job that waits (queued, sleeping, waiting for an event) ends cancelled at once; a running step gets its abort signal, no new step starts, and the job ends cancelled when that step returns (`cancelling` until then). An ended job stays as it ended.
- A fragment whose jobs are its own, not its Workflows (an FSM process run), provides them to the runtime's `Jobs` from its runtime half's `start` (`jobs.provide(source)`, core.sdk's `JobSource`): they are listed, read and cancelled here as any job, each named `<fragment>:<id>`, under the same rules; a cancel goes to the fragment's source.
- A job that waits on a person's answer says so (`JobInfo.waitsOn`): `ask-user` (an agent's question), `approval` (a write the Ask policy holds) or `request` (an FSM run's open request). A Workflow's run marks the wait with `this.env.job.waitOn(kind, wait)`; a `JobSource` sets it on its jobs. The Jobs list and a job's view show it as a badge beside the status ("Needs an answer", "Needs approval"); it is gone once the wait ends or the job ends.
- Who: a job's starter sees and cancels it; admins (the runtime's owner) see and cancel every job. An agent's job runs as its user and is marked with the agent; an agent sees its user's jobs and cancels only the ones it started; one held to chosen files (`withinFiles`) sees only the ones it started under the same files. A job a caller does not see answers 404, as a missing one; one they see but may not cancel, 403.
- The Jobs list (`ShowJobs`, `jobsView(user)`) and a job's view (`OpenJob`, `jobView(user, job)`) are a member's own (`params.user`), filled as that member through the commands. When a job changes, the fragment announces `JobsChanged` and the open views reload (`viewType({ on })`): the list is marked `stale`, a job's view only when its own job moved on, and their panels read them again as their member; a job's view reads only the log lines after its last stamp. Each view type carries its tab's title and icon ("Jobs", and a job's own title once read). Their actions (refresh, open, cancel) run as the member.
- The list is by day, Today and Earlier (a job not ended is today's, however long ago it started), says how long each ended job took, and under its title how many are in progress and how many wait for the member. Cancel in a view asks first, in the workbench's dialog on the member's own page; the `cancel` command itself asks nothing. The view goes on while the question is open.
- When a job ends (done, failed or cancelled), its starter alone is notified through the workbench's per-member notifications, in the workspace's language, with a button that opens the job's view.
- The client half draws both views (`JobsList`, `JobView`) with the shadcn kit (Table, Badge, Progress, ScrollArea); below 36rem of its card the list stacks, a job per block. Its texts, menu and notifications are translated by the sidecar `system.jobs.l10n` (de, fr, ru).
- The work under way on files: a job started with `resources` (URIs, at most 100) shows its progress on those files and folders wherever they are listed, through `system.files`' `FileProgress`, announced at most four times a second. Whoever may read a file sees that something works on it and how far it is. The job's title, and the button that opens it, are for those who see the job. A job waiting for a person's answer shows none.

## Requires

- The runtime's `Jobs` (the job index) and `Views`; `@statewalker/system.l10n` (`L10n`); `@statewalker/system.workbench` (`Workbench`) for the starter's notifications.
- The host's Workflows (workerd's engine on workerd and CellB, Cloudflare's on Cloudflare): a host that runs none has no `ctx.jobs`.
- `@statewalker/system.files/api`: the token `FileProgress` it provides. The fragment itself need not be installed.
- For the client half: `@statewalker/core.shell.browser` (`useModel`, `runOn`), `@statewalker/core.ui.view-shadcn`, React.

## Use

A fragment starts a job from its server part and reports from its Workflow; people and agents follow it through this fragment's commands.

```ts
// the fragment's Workflow, declared by its server part under its name "export"
export class ExportNotes extends WorkflowEntrypoint<{ notes: string[] }> {
  async run(event: WorkflowEvent<{ notes: string[] }>, step: WorkflowStep) {
    const { notes } = event.payload;
    for (let i = 0; i < notes.length; i++)
      await step.do(`note-${i}`, async () => {
        await this.env.job?.log(`exported ${notes[i]}`);
        await this.env.job?.progress({ done: i + 1, total: notes.length });
      });
    return { exported: notes.length };
  }
}
// its server part, called as the caller through its adapter (`ctx.get(Exports).export(notes)`)
export const server = defineServer({
  export: ({ jobs }, notes: string[]) => jobs?.start(ExportNotes, { title: "Export notes", params: { notes } }),
}, { workflows: { export: ExportNotes } }); // started by its value, typed by its params

// a member, or their agent
const { jobs } = await app.run(ListJobs); // [{ id, title: "Export notes", status: "running", progress: { done: 3, total: 10 }, … }]
const job = await app.run(GetJob, { job: jobs[0].id, since: 0 }); // { …, log: [{ stamp: 1, text: "exported a" }, …], stamp: 3 }
await app.run(CancelJob, { job: job.id }); // { …, status: "running", cancelling: true }
```

An application includes it by listing `system.jobs` in `Application.fragments`, with `system.workbench` for the notifications.

## Test

`tests/app.ts` is the fragment's test application: this fragment, `system.l10n`, `system.workbench`, a stand-in (`tests/stand-in.ts`) whose Workflow runs steps that log and report progress, wait at gates (on a person, with `ask`), run long until cancelled, or fail, a stand-in whose own tasks are jobs it provides, and one that tries to provide another's (`tests/source-stand-in.ts`); in the Node host (CellB in process, workerd's Workflows engine), driven through the edge as alice (the owner), bob and carol (editors) and alice's agents.

- `tests/jobs.test.ts`: a job started and answered at once, its progress and log followed, a reader catching up from a stamp, after the host slept too; a waiting job cancelled at once; a running step aborted and no step after it; a failed step erroring the job; a job waiting on `ask-user` or an approval flagged until it moves on or ends; a job and its log seen and cancelled by their starter and admins only (404 for the others); an agent's job marked with it, an agent cancelling only its own (403).
- `tests/views.test.ts`: a member's Jobs list, theirs alone, stale as a job moves on and read again; a job's view showing its progress and log, catching up from its stamp, and cancelling it, stale when its own job moves on and not for another's; the starter alone notified when a job ends, with a button that opens it.
- `tests/sources.test.ts`: a fragment's own jobs (`tests/source-stand-in.ts`, a `JobSource` from its `start`) listed beside the Workflows', read and cancelled by their starter and admins only, an agent's cancelled by it alone; a fragment refused another fragment's jobs, and a provide outside its start; a member's Jobs list stale as one changes, its starter notified when it ends.
- `tests/files.test.ts`, with `system.files`: a job's files show how far it is until it ends; who does not see the job learns only that something works on them; a job waiting for a person shows none; progress announced at a pace.
- `tests/client.test.tsx` (jsdom): the panels and their tabs. `tests/contract.test.ts`: the api, every command with its title, its output and descriptions, and the view types' tab titles. `tests/l10n.test.ts`: the sidecar.
- On workerd and in Chromium: the template application's scenario (`apps/template/scripts/scenario.ts`) runs the hello fragment's greeting job through these commands on every host.

`pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.hello`](../org.statewalker.hello), [`org.statewalker.map-archives`](../org.statewalker.map-archives), [`org.statewalker.notes-export`](../org.statewalker.notes-export), [`org.statewalker.reports`](../org.statewalker.reports), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.summaries`](../org.statewalker.summaries), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/template`](../../apps/template).
<!-- layer:end -->
