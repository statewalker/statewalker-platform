---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.workbench": minor
---

A person's own perspective.

- A view goes to another place, or out of it, in its menu (Places) or with Arrange Views in Places… It is kept for that person, over what the application says, so an update of the application doesn't undo it. Reset Layout puts the views back.
- Save as a Perspective… keeps the places under a name. Its maker may share it with the workspace, and delete it.
- An agent may propose one: `ListPerspectives` tells the views there are, `SavePerspective` asks the person first.
- View has the submenu Perspective for all of it.
- `viewCommands`, `placesIn` and `placeViews` (`@statewalker/core.sdk`) are how the views of places are found.
- `describe()` always gives `perspectives`, also the one of an application without places.
