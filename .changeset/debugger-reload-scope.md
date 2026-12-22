---
"@statewalker/fragment.fsm-process": patch
---

The FSM process fragment announces `RunsChanged` with the run each act moved, and its debugger's panels reload only for their own run's acts (statewalker-platform#554): a Cancel no longer reloads every open debugger, so its cost stays flat as open debuggers grow. Its alarm announces only the runs a timer moved.
