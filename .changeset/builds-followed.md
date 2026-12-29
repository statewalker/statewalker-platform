---
"@statewalker/fragment.build": patch
---

After a page reload or a sleep, what a build writes is told again to its readers and previews: a view that read the builds while a build started opened a second engine over the same state. A project built before is followed from the runtime's start, whether or not anyone looks at its builds (statewalker-platform#808).
