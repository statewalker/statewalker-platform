// Where a deployment is seen: a mount of the kind of storage `deployment`, at `deployed/<name>`,
// whose files are those of the release in use and which nobody writes in. Which release that is, is in
// the mount alone, so putting another in use is one change.

import { adapterToken, childUri, type Mount, provide, type Workspace } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import type { ScriptsBundle } from "@statewalker/fragment.scripts/api";
import { type FilesSpec, StorageTypes } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import { ID, type Release } from "./api.js";
import type { Opened } from "./server.js";

export const BACKEND = "deployment";

export interface DeployedSpec extends FilesSpec {
  /** The key of its instance. */
  deployment: string;
  /** The release in use. */
  release: string;
}

export function specOf(mount: Mount): DeployedSpec | undefined {
  const spec = mount.options.files as FilesSpec | undefined;
  return spec?.backend === BACKEND ? (spec as DeployedSpec) : undefined;
}
export const deployed = (workspace: Workspace) =>
  workspace.mounts().flatMap((mount) => {
    const spec = specOf(mount);
    return spec ? [{ mount, spec }] : [];
  });

/** What the runtime asks of a deployment's instance: no command reaches it. */
export interface InstanceApi {
  rpc(release: string, method: keyof FilesRpc, args: unknown[]): Promise<unknown>;
  read(): Promise<{ project: string; releases: Release[]; opened: Opened }>;
  open(opened: Opened): Promise<void>;
  visited(
    release: string,
    paths: string[],
  ): Promise<{ opened: Opened; file?: { path: string; size: number } }>;
  next(): Promise<string>;
  add(project: string, release: Release, scripts?: ScriptsBundle): Promise<void>;
  scripts(release: string): Promise<ScriptsBundle | null>;
  drop(releases: string[]): Promise<void>;
  using(release: string): Promise<void>;
}
export interface InstancesApi {
  of(deployment: string): InstanceApi;
  erase(deployment: string): Promise<void>;
}
export const Instances = adapterToken<InstancesApi>(`${ID}/instances`);
export const instancesIn = (workspace: Workspace) => workspace.requireFor(Instances, undefined);

/** The files of a release, to fill it. */
export const filesOf = (instance: InstanceApi, release: string): FilesApi =>
  newFilesRpcClient({
    rpc: new Proxy({} as FilesRpc, {
      get:
        (_, method) =>
        (...args: unknown[]) =>
          instance.rpc(release, method as keyof FilesRpc, args),
    }),
  });

function readOnly(files: FilesApi, title: string): FilesApi {
  const refuse = async (): Promise<never> => {
    throw new AuthError(403, `${title} is a deployment: change its project and deploy it again`);
  };
  return {
    read: (path, options) => files.read(path, options),
    list: (path, options) => files.list(path, options),
    stats: (path) => files.stats(path),
    exists: (path) => files.exists(path),
    write: refuse,
    mkdir: refuse,
    remove: refuse,
    move: refuse,
    copy: refuse,
  };
}

/** The kind of storage: only `deploy` mounts one. */
export const deploymentStorage = () =>
  provide(StorageTypes, {
    level: "workspace",
    create: (at) => {
      const workspace = at as Workspace;
      return {
        id: BACKEND,
        title: "Deployment",
        icon: "server",
        backend: BACKEND,
        offered: false,
        readOnly: true,
        parameters: [],
        toSpec: (_, { spec }) => spec ?? { backend: BACKEND },
        fromSpec: () => ({}),
        describe: (spec) => `#${(spec as DeployedSpec).release}`,
        open: (name) => {
          const mount = workspace.mount(name);
          const { deployment, release } = specOf(mount) as DeployedSpec;
          return readOnly(filesOf(instancesIn(workspace).of(deployment), release), mount.title);
        },
      };
    },
  });

/** Tells that all of a deployment's files are others now. */
export function moved(workspace: Workspace, { root }: Mount, output: string) {
  for (const path of [".project/manifest.json", output].filter(Boolean))
    workspace.changed(childUri(root, path));
  workspace.changed(root);
}
