---
"@statewalker/devkit.app.node": minor
---

An application on a server starts sooner: `serverCommand`'s `prepare` makes the Worker's bundle that CellB loads once, after the build, and each start takes it from there. A start that finds none makes it. `cellbHost` takes the folder as its last argument.
