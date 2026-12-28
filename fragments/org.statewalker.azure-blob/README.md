# @statewalker/fragment.azure-blob

Azure Blob Storage as a kind of storage: a user mounts a container, or a folder in it, in any folder of the explorer, and every files command works on it as on any other storage. It gives the form's fields, the reasons a container does not open, and the `azure-blob` files backend an application's hosts import.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/storage-type` | workspace | any |  |

**Requires**

`system.l10n/api` (adapter)
<!-- provides:end -->

- The kind of storage `azure`. Its form asks for the storage account, the container, an optional folder in it, the account key or a SAS token (the token alone, or the whole address the portal gives), and the service's address where it is not Azure's own (the Azurite emulator, a sovereign cloud).
- `./api`: `BACKEND` and `AzureBlobSpec`, the storage spec of its mounts. The secret is in the user's vault; the spec holds a `vault:` reference.
- `./backend`: importing it registers the `azure-blob` files backend. It lists the container once when a mount opens, so a wrong key is said there and not at the first file.
- Why a container does not open is said with what to change: no such container, a wrong or expired key or token, a token without the rights needed, an account that takes no keys, an account that does not answer.

## Requires

- `@statewalker/system.files`: its `StorageTypes` takes the kind of storage; its commands mount, configure and reconnect. The runtime's vault keeps the secret, so the user's page has to be open the first time.
- `@statewalker/system.l10n`: the form's and the messages' languages (German, French and Russian in `./l10n`).
- `@statewalker/webrun-files-azure`, which needs only `fetch` and WebCrypto, so the backend runs in Node, in a Worker and in a browser.

## Use

```ts
import "@statewalker/fragment.azure-blob/backend";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import azureBlob from "@statewalker/fragment.azure-blob";
import files from "@statewalker/system.files";
import { ListStorageTypes, MountStorage } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, withServer(files, filesServer), azureBlob]);
await app.run(ListStorageTypes); // { types: [ …, { id: "azure", … }] }
await app.run(MountStorage, {
  type: "azure",
  uri: "resource://notes", // the folder to mount it in
  title: "Team",
  values: { account: "acme", container: "docs", secret: "<account key or SAS token>" },
}); // { uri: "resource://notes/team", status: { ok: true }, … }
```

Without `values`, `MountStorage` asks for them in the form. An application lists the fragment in `Application.fragments` and imports `./backend` in its `src/hosts/backends.ts`, as `apps/files` does; on a host without the backend the kind is not offered.

## What will surprise you

- A SAS token needs the rights to read, add, create, write, delete and list, on containers and objects.
- Where the application runs in the browser, the storage account must allow the page's address (CORS).
- Blob Storage has no rename: moving a file or a folder copies it, then deletes the original.

## Test

- `tests/storage.test.ts`: a container played by `fetch`, mounted by its values, its files listed, read and written; the key in the vault alone; wrong values refused before anything is stored; each of Azure's refusals said in plain words; a key, a SAS token and a SAS address told apart.
- `tests/contract.test.ts`: the fragment and its api, and a German, French and Russian text for everything the form says.

The backend itself is tested on Azurite, Microsoft's emulator, in `@statewalker/webrun-files-azure`. All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`apps/files`](../../apps/files).
<!-- layer:end -->
