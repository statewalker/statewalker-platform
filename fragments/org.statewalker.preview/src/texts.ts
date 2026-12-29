// Every text the client half shows, by key, in English. The preview view translates them all
// (`labels` in its data model); the sidecar `org.statewalker.preview.l10n` gives the other
// languages under the same keys, and the tab's title (`views.preview`, the view type's).

export const TEXTS = {
  "view.project": "Project",
  "view.pin": "Stay on this project",
  "view.reload": "Reload",
  "view.build": "Build",
  "view.open": "Open in a new tab",
  "view.noprojects": "No project to preview.",
  "view.nooutput": "Nothing built yet: build the project to preview it.",
  "view.nosessions":
    "No session origin here: the page's host serves none, so nothing can be previewed.",
  "view.isolated": "Cross-origin isolated",
} as const;
