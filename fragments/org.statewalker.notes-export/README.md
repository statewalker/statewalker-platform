# @statewalker/fragment.notes-export

The fragment `org.statewalker.notes-export` (statewalker/statewalker-root#831, N4): an Export action
on the notes view (`org.statewalker.notes`' actions point), every export kept in the fragment's
own instance with the version that made it, an Exports view, and `export` / `list` for agents and
MCP. It is not in the notes application's baseline: a runtime installs it while running, and
removing it keeps its exports.
