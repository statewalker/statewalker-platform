---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
"@statewalker/system.workbench": minor
---

The theme can follow the system's (`system.workbench/theme`: `light`, `dark` or `system`), and it is each person's own: theirs goes before the workspace's. The owner's choice is in their profile, on every workspace of theirs; any other member's is kept in the workspace, and nobody else sees it. Who only reads may switch the theme too. With `branding.personal: { styles, accent }` an application lets a person choose a named style and an accent colour in the settings (Appearance), for every device of theirs. An accent that would make text unreadable is drawn darker or lighter, and the settings say so. The views shown inside the settings no longer stay as tabs once the settings close. A workspace setting that holds something of each member (`OF_MEMBERS`: its key starts with `members.`) is left out of a runtime's export.
