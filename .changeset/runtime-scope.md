---
"@statewalker/core.host.workerd": patch
---

The Worker that `runtimeSupervisor` loads for a runtime with installed fragments reaches only that runtime's fragment instances, its owner's profile and its owner's archives. Each such runtime gets a Worker of its own, and a runtime deleted after its removal window leaves no code or data behind; only its owner can make another one under its name. A runtime with an archive installed before this version does not start, because its owner was not recorded: make one under another name.
