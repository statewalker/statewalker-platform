// The app runtime (`@statewalker/kernel-legacy.core/runtime`): the server part of the kernel that runs an
// app runtime's fragments. Apart from the root entry, so that code reading manifests and runtime
// configurations does not load the Workspace it builds.
export * from "./app-runtime-object.js";
export * from "./runtime-settings.js";
