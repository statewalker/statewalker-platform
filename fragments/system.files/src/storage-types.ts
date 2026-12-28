// The kinds of storage this fragment brings (statewalker/statewalker-root#1135): what every host
// keeps itself (its memory, its database, a folder of the server where there is one) and what a
// person's browser keeps (its private storage, a folder of their computer), served by their page.
// Fragments bring the others, each with its backend (S3: system.s3).

import { type FilesSpec, provide } from "@statewalker/core.sdk";
import { type StorageType, StorageTypes } from "./api.js";

const text = (value: unknown) => String(value ?? "").trim();

/** A folder's name in the browser's private storage: one plain segment. */
const folderName = (value: unknown) =>
  text(value)
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[.-]+|-+$/g, "");

/** The root of a storage told by its name alone: a mount's own keeps what it says, nothing too (its
 * files are where they were); a new one gets the mount's name. */
const rootOf = (spec: FilesSpec | undefined, name: string) =>
  !spec ? { root: name } : spec.root === undefined ? {} : { root: spec.root };

const TYPES: StorageType[] = [
  {
    id: "memory",
    title: "In Memory",
    icon: "memory-stick",
    help: "Temporary files: they are gone when the server that runs this workspace restarts.",
    order: 10,
    backend: "memory",
    parameters: [],
    toSpec: (_, { name, spec }) => ({ backend: "memory", ...rootOf(spec, name) }),
    fromSpec: () => ({}),
    describe: () => "memory",
  },
  {
    id: "browser",
    title: "Browser Storage",
    icon: "app-window",
    help: "Kept by this browser on this device. Others reach it while the app is open here.",
    order: 20,
    backend: "page-opfs",
    parameters: [
      {
        name: "root",
        label: "Folder in the browser's storage",
        help: "Leave empty for a new one. The same name opens the same files.",
      },
    ],
    toSpec: ({ root }, { name, spec }) => ({
      backend: "page-opfs",
      // a folder left as it was keeps its very name: a new one would be another, empty folder
      ...(spec && text(root) === text(spec.root)
        ? rootOf(spec, name)
        : { root: folderName(root) || spec?.root || name }),
    }),
    fromSpec: ({ root }) => ({ root: root ?? "" }),
    describe: ({ root }) => `browser: ${root ?? ""}`,
  },
  {
    id: "folder",
    title: "Local Folder",
    icon: "laptop",
    help: "A folder of this computer. Others reach it while the app is open here.",
    order: 30,
    backend: "page-local",
    parameters: [{ name: "handle", label: "Folder", type: "folder", required: true }],
    toSpec: ({ handle }) => ({ backend: "page-local", handle: text(handle) }),
    fromSpec: ({ handle }) => ({ handle: handle ?? "" }),
    describe: () => "local folder",
  },
  {
    id: "database",
    title: "Database",
    icon: "database",
    help: "Kept by this workspace, in its own database.",
    order: 80,
    backend: "sqlite",
    parameters: [],
    toSpec: (_, { name, spec }) => ({ backend: "sqlite", ...rootOf(spec, name) }),
    fromSpec: () => ({}),
    describe: () => "database",
  },
  {
    id: "server",
    title: "Server Folder",
    icon: "server",
    help: "A folder of the computer that runs this workspace.",
    order: 90,
    backend: "node",
    parameters: [
      {
        name: "root",
        label: "Folder on the server",
        placeholder: "/srv/files",
        required: true,
      },
    ],
    toSpec: ({ root }) => ({ backend: "node", root: text(root) }),
    fromSpec: ({ root }) => ({ root: root ?? "" }),
    describe: ({ root }) => `server: ${root ?? ""}`,
  },
];

export const storageTypes = () =>
  TYPES.map((type) => provide(StorageTypes, { level: "workspace", create: () => type }));
