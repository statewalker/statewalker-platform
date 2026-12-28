# @statewalker/fragment.google-drive

Google Drive as a kind of storage: a user mounts a folder of Google Drive, or a whole drive, in any folder of the explorer, and every files command works on it as on any other storage. It gives the form's fields, the reasons a folder does not open, and the `google-drive` files backend an application's hosts import.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/storage-type` | workspace | any |  |

**Requires**

`system.l10n/api` (adapter)
<!-- provides:end -->

- The kind of storage `gdrive`. Its form asks for the folder (its address in Google Drive, or its id; empty for the whole drive) and Google's credentials, a JSON file: a service account's key, or an authorized user's credentials with a refresh token.
- `./api`: `BACKEND` and `GoogleDriveSpec`, the storage spec of its mounts. The credentials are in the user's vault; the spec holds a `vault:` reference.
- `./backend`: importing it registers the `google-drive` files backend. It lists the folder once when a mount opens, so wrong credentials are said there and not at the first file.
- Why a folder does not open is said with what to change: credentials Google refuses, a folder not shared with them, the Drive API turned off in their project, no answer.

## Requires

- `@statewalker/system.files`: its `StorageTypes` takes the kind of storage; its commands mount, configure and reconnect. The runtime's vault keeps the secret, so the user's page has to be open the first time.
- `@statewalker/system.l10n`: the form's and the messages' languages (German, French and Russian in `./l10n`).
- `@statewalker/webrun-files-gdrive`, which needs only `fetch` and WebCrypto, so the backend runs in Node, in a Worker and in a browser.

## Use

```ts
import "@statewalker/fragment.google-drive/backend";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import googleDrive from "@statewalker/fragment.google-drive";
import files from "@statewalker/system.files";
import { ListStorageTypes, MountStorage } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, withServer(files, filesServer), googleDrive]);
await app.run(ListStorageTypes); // { types: [ …, { id: "gdrive", … }] }
await app.run(MountStorage, {
  type: "gdrive",
  uri: "resource://notes", // the folder to mount it in
  title: "Team",
  values: {
    folder: "https://drive.google.com/drive/folders/<id>",
    secret: "<the credentials file's JSON>",
  },
}); // { uri: "resource://notes/team", status: { ok: true }, … }
```

Without `values`, `MountStorage` asks for them in the form. An application lists the fragment in `Application.fragments` and imports `./backend` in its `src/hosts/backends.ts`, as `apps/files` does; on a host without the backend the kind is not offered.

## What will surprise you

- A service account sees only what is shared with its address, and has no room of its own: it can create files only in a shared drive.
- Google Docs, Sheets, Slides and shortcuts are not files, and are not shown.
- A removed file goes to the drive's trash.
- Drive allows several files of one name in a folder; the most recent one is shown.

## Test

- `tests/storage.test.ts`: a folder played by `fetch`, mounted by its address, its files listed and read; the credentials in the vault alone; wrong values refused before anything is stored; each of Google's refusals said in plain words; the forms of a folder's address.
- `tests/contract.test.ts`: the fragment and its api, and a German, French and Russian text for everything the form says.

The backend itself is tested over an in-memory Drive in `@statewalker/webrun-files-gdrive`; Google has no emulator. All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`apps/files`](../../apps/files).
<!-- layer:end -->
