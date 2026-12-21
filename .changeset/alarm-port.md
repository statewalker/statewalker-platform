---
"@statewalker/core.host.workerd": minor
---

An alarm port for the Worker shells (statewalker-root#995): `runtimeWorker(catalog, { alarms })` and `fragmentWorker(fragment, { alarms })` take `alarms({ ctx, env, kind })`, which returns the `{ set, delete }` port an app runtime's window and an instance's `ctx.alarm` use instead of the object's own `ctx.storage` alarm. A supervisor that runs these classes in a Durable Object facet, which cannot set alarms, passes a port that reaches the supervisor. Without the option, nothing changes.
