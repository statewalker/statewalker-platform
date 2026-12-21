// The notebooks builder's server part, the package's `./server` entry, built and loaded apart
// from its runtime half: its instance's storage, where its builder's engines keep their state
// (webrun-files-rpc over the instance's SQLite storage, `stateServer` of org.statewalker.build).

export { stateServer as server } from "@statewalker/fragment.build/builder";
