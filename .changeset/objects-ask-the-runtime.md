---
"@statewalker/core.kernel": minor
"@statewalker/core.app-runtime": minor
"@statewalker/core.host.workerd": minor
"@statewalker/devkit.app-shell.node": minor
---

A fragment's Durable Objects ask its app runtime (statewalker-root#942): the runtime half answers with `f.answer((op, args) => …)`, the server half asks with `ctx.ask(op, args)`, and the objects reach the runtime's internal `objectCall` (also over `RUNTIME_SERVICE` on Cloudflare). `FragmentLink.answer` and `ServerContext.ask` are new and required, so a hand-made link or context in a test needs them. Cloudflare's `cloudflareConfig` declares a fragment's object classes in its own Worker (bindings, a migration per class, `nodejs_compat`), and `fragmentWorker` binds them as `ctx.objects`; the devkit's workerd and Cloudflare builds put an imported `.wasm` beside the Worker as a module, workerd's configuration binds the catalog's objects, and the browser's wrangler configuration declares them.
