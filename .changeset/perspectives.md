---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/system.workbench": minor
"@statewalker/system.explorer": patch
"@statewalker/system.jobs": patch
---

Perspectives: an installed application brings its own places, and each person chooses between them.

- A place takes views by the tags of the commands that open them (`takes`), and so does a group of the View menu. A view installed later finds its place by itself, and is marked as new.
- A fragment's `application` may have `places`, a `title` and an `icon`. With two sets of places or more, the page has a switch; `ChoosePerspective` keeps the choice of each member.
- `VIEW_TAGS`, `STANDARD_PLACES` and `VIEW_GROUPS` (`@statewalker/core.sdk`) are the broad tags, the usual places and the views read as tabs.
- View has Choose a Perspective… and Reset Layout. Views that no place of the perspective names are under Other Views.
- New fragments: `org.statewalker.household`, `org.statewalker.research`, `org.statewalker.development`.
