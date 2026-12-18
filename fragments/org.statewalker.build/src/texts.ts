// Every text the client half shows, by key, in English. The Problems view translates them all
// (`labels` in its data model), so the client half draws in the interface language; the sidecar
// `org.statewalker.build.l10n` gives the other languages under the same keys.

export const TEXTS = {
  "view.title": "Problems",
  "view.refresh": "Refresh",
  "view.empty": "No problems.",
  "view.noprojects": "No project here has a builder.",
  // the builds
  "builds.title": "Builds",
  "builds.project": "Project",
  "builds.builder": "Builder",
  "builds.state": "State",
  "builds.output": "Output",
  "builds.build": "Build",
  "builds.rebuild": "Rebuild all",
  "builds.clean": "Clean",
  "state.idle": "Not built",
  "state.queued": "Queued",
  "state.running": "Building",
  "state.ok": "Built",
  "state.failed": "Failed",
  // the problems
  "problems.title": "Problems",
  "problems.severity": "Severity",
  "problems.message": "Message",
  "problems.file": "File",
  "problems.builder": "Builder",
  "severity.error": "Error",
  "severity.warning": "Warning",
} as const;
