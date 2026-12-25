---
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/system.workbench": minor
"@statewalker/system.files": minor
---

Each page has its own tabs of files, and each tab its history. A link opens in the tab it is in (`context.open` of a client half's component, `openFile` of the shell), Ctrl+click in a new one; Back and Forward go through what a tab showed; an editor closes with the last tab that shows it. A file opens on the page that asked: a call carries its page (`CommandScope.page`), and `system.files/open` takes `focus: false`. A moved file stays in its tab and its editor.
