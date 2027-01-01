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
  "view.nooutput": "This project is not built yet. Its pages show here once it is.",
  "view.nopage": "This project has no page to show.",
  "view.first":
    "The project is being built. The page shows here once it is; the first build can take a minute or two.",
  "view.nosessions":
    "No session origin here: the page's host serves none, so nothing can be previewed.",
  "view.elsewhere":
    "Another window or tab of your browser shows this page. Close it there, then open it here again.",
  "view.path": "Address in the site",
  "view.phone": "Phone width",
  "view.choose": "Choose elements for the chat",
  "view.choosing":
    "Click an element, or go to it with the arrow keys and press Enter. Escape ends.",
  "view.chosen": "In the chat: {name}",
  "view.done": "Go to the chat",
  "view.using": "The assistant uses this page",
  "view.stop": "Stop",
  "view.barred": "You stopped the assistant: it no longer uses this page.",
  "view.allow": "Allow again",
  "view.building": "Building…",
  "view.rebuilding": "Building… This is the page of the last build.",
  "view.failed": "The build failed. This is the last build that worked.",
  "view.failed-first": "The build failed: there is nothing to show yet.",
  "console.title": "Console",
  "console.clear": "Clear",
  "console.empty": "What the page writes to its console, and its errors, show here.",
  "console.reached":
    "Breakpoint reached. Open the browser's developer tools (F12) to stop here and step.",
  "view.isolated": "Cross-origin isolated",
} as const;
