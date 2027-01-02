// Every text the client half shows, by key, in English. The Problems view translates them all
// (`labels` in its data model), so the client half draws in the interface language; the sidecar
// `org.statewalker.build.l10n` gives the other languages under the same keys.

export const TEXTS = {
  "view.title": "Problems",
  "view.empty": "No problems.",
  "view.noprojects": "No project here has a builder.",
  "view.looking": "Looking at the projects…",
  // the builds
  "builds.title": "Builds",
  "builds.build": "Build",
  "builds.rebuild": "Rebuild all",
  "builds.clean": "Clean",
  "builds.fix": "Fix with the assistant",
  "state.idle": "Not built",
  "state.queued": "Queued",
  "state.running": "Building",
  "state.ok": "Built",
  "state.failed": "Failed",
  // the problems
  "problems.title": "Problems",
  "problems.editor": "Editor",
  "problems.dismiss": "Take off the list",
  "severity.error": "Error",
  "severity.warning": "Warning",
} as const;

/** The notifications' and the jobs' texts (the runtime's, in the workspace's language):
 * `{project}` its name, `{builder}` the builder's title, `{count}` the errors (one, other). */
export const NOTICES = {
  "notify.failed": "{project} ({builder}): the build failed",
  "notify.failed.one": "{project} ({builder}): the build failed (1 error)",
  "notify.failed.other": "{project} ({builder}): the build failed ({count} errors)",
  // a builder that judges the others (tests)
  "notify.found.one": "{project} ({builder}): 1 problem",
  "notify.found.other": "{project} ({builder}): {count} problems",
  "notify.none": "{project} ({builder}): no problems",
  "notify.ok": "{project} ({builder}): the build succeeded",
  "notify.problems": "Problems",
  // a build's job, as the Jobs views list it: `{project}` its name, `{builder}` its title
  "job.title": "Build {project} ({builder})",
  // the job of a chain (what is derived from a project's files) that takes long
  "chain.title": "Read the files of {project}",
} as const;

/** The dialog of a new project. */
export const NEW_PROJECT = {
  "new.title": "New project",
  "new.name": "Name",
  "new.template": "Start from",
  "new.ok": "Create",
  "new.cancel": "Cancel",
} as const;
