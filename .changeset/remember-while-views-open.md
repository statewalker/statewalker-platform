---
"@statewalker/core.host": patch
"@statewalker/core.sdk": patch
---

What changes while the open views come back after the runtime slept is stored at once: a file opened, closed, moved or deleted, or typing, while a slow or locked storage holds up the others, is no longer forgotten when the runtime sleeps again before all are open.
A runtime that slept with a load still under way no longer stores its older views over those of the one after it, which could bring back older unsaved typing.
