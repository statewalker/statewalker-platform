# @statewalker/core.app-shell.node

The application shell on Node: the bundles of an application on the platform (`appBuilder`: its Worker for workerd and CellB, its Cloudflare deployment generated from the catalog, its page with the fragments' client halves and assets), the WebSocket upgrade and bridge a Node server uses, and Durable Object storages kept in files.

Split out of `apps/platform-model/scripts`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S12). An application keeps its own `scripts/build.ts` (its folder, catalog, fragment folders and vendored files on `appBuilder`), its runner and its scenario.
