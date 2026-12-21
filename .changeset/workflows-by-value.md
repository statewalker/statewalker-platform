---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": patch
"@statewalker/fragment.wiki": patch
"@statewalker/fragment.build": patch
"@statewalker/fragment.notes-export": patch
---

Workflows by value (ADR fragment-declaration-api, amendment of 2026-12-21; statewalker-root#1026). A server method names a Workflow by the value its server part declares, never by its name: `ctx.jobs.start(Flow, { title, params })` and `workflowOf(ctx, Flow)`, the value found by identity among the declared ones (one not declared throws). The handle types the call: its params (a `WorkflowEntrypoint<P>` class's by its generic, `workflow(fn)`'s by its `WorkflowRun<P, S>` argument) and its result, inferred into `WorkflowHandle<P, O>`, so `status().output` is typed (`WorkflowParams`, `WorkflowOutput`, `WorkflowOf`). Breaking: the string forms are removed, `jobs.start("name", …)` and the context's Workflows by name (`ctx.workflows.<name>`, `workflows["name"]`); `ServerContext.workflows` is now `ServerWorkflows`, reached through `workflowOf`. A Workflow's name, its key in `defineServer(methods, { workflows })`, stays its identity on the hosts and in the jobs and instances that store it: each fragment's contract test records the names.
