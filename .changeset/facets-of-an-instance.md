---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.host.workerd": minor
"@statewalker/devkit.app.node": minor
---

A fragment that declares the Worker Loader runs the Durable Object classes of the code it loads: `ctx.facets` starts each in a facet of the fragment's instance, with a SQLite storage of its own, and the loaded Worker's `getDurableObjectClass(name, { props })` gives the class. A facet is erased with its instance. `fragmentConfig(url, { archive: false })` leaves out the run on the built archive, whose instance has no facets (statewalker-platform#381).
