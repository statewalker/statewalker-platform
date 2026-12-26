// The hosts an application's cross-host scenario runs on, and what its scenario shares
// (statewalker-platform#338): `runOnHost(app, host, scenario)`, the page for a person (`serve`),
// and the scenario's kit.
export * from "./kit.js";
export * from "./run.js";
export { serverCommand, startServer } from "./server.js";
