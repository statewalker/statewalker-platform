---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
"@statewalker/core.host.workerd": minor
---

Workflows of fragments loaded at run time (statewalker-root#983). A host declares one Workflow, `FRAGMENT_WORKFLOW`, and exports its class, `FragmentWorkflow`, which `runtimeWorker(catalog, { shared })` gives; every fragment installed from the archive store then has `ctx.workflows` and `ctx.jobs`, with no configuration of its own. An instance finishes on the archive it started with; an upgrade reaches the instances created after it. New in the kernel: `loadedWorkflowScopeOf`, `serverWorkflowsOf`, `WorkflowCode`, and the `code` option of `scopedWorkflow`. A host's `LoadedServer` now names its archive (`code`), and `FacetHost` answers `workflowCall` and `jobStart`.
