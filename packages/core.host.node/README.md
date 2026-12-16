# @statewalker/core.host.node

The in-process host on Node: the app runtime's cells in one process, over stand-ins for Durable Object storage (node:sqlite), for fast runs, development servers and tests (`localHost(catalog)`); and `./backends`, the Node files backend (a project in a directory of the machine).

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S8).
