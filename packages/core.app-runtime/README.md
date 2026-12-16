# @statewalker/core.app-runtime

The app runtime: the runtime, fragment-instance and profile cells (Durable Objects on every host),
the RPC each cell kind answers (`dispatch`, `apiPath`, `contentPath`), and the runtime's view hub
(`RuntimeViews`, on `@statewalker/webrun-views`' declarative module) with its test client
`Subscriber`. The hosts (workerd, Node in process, CellB in a tab) construct the cells; this
package holds no host code.

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S6).
