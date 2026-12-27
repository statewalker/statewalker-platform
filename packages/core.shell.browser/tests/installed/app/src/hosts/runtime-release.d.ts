// The host release's runtime modules, which buildWorkerd writes before it bundles the entry
// (appBuilder's `runtimeRelease`): typed here, so the entry typechecks before a build.
declare module "*/workerd/runtime-release.json" {
  const release: import("@statewalker/core.host.workerd/worker").RuntimeRelease;
  export default release;
}
