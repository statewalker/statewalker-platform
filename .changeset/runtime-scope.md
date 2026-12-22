---
"@statewalker/core.host.workerd": patch
---

The Worker that `runtimeSupervisor` loads for a runtime with installed fragments reaches only that runtime's fragment instances, its owner's profile and its owner's archives. Each such runtime gets a Worker of its own, and a runtime deleted after its removal window leaves no code or owner behind. An archive installed before this version needs its runtime to be made again: its owner was not recorded.
