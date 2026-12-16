# @statewalker/core.host.workerd

The Worker hosts (workerd, CellB, Cloudflare): `runtimeWorker(catalog)`, the app runtime's Worker with its three Durable Object classes and the edge as its fetch; `fragmentWorker(fragment)`, one fragment's Worker on Cloudflare; and `cloudflareConfig(catalog)`, the deployment's wrangler configurations generated from the catalog.

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S8).
