# @statewalker/system.s3

S3 buckets as storage: a user adds a bucket of AWS, MinIO, RustFS or R2 (under an optional folder) as a Mount, and every files command works on it as on any other storage. It gives the page to add, test, edit and remove these connections, and the `s3` files backend that an application's hosts import.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`system.s3/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `add-connection` | Add S3 Storage… | write |  | `exists`, `missing`, `not-endpoint`, `vault` |
| `edit-connection` | Edit S3 Storage… | write |  | `not-found`, `secret-again`, `missing`, `not-endpoint`, `vault` |
| `remove-connection` | Remove S3 Storage | write |  | `not-found` |
| `test-connection` | Test S3 Connection | write |  | `not-found` |
| `list-connections` | S3 storages | write |  |  |
| `show-storages` | S3 Storages | write |  |  |

**View types**

`system.s3/storages`

**Menu items and keys**

- View: S3 Storages (`show-storages`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/storage-type` | workspace | any |  |
| `system.files/storage-type` | workspace | any |  |

**Requires**

`system.files/project` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- A connection is the Mount `s3-<id>`, the user's own (kept in their profile, so every runtime of theirs mounts it), whose storage is `{ backend: "s3", s3: S3Connection }`. Its secret key is kept in the user's vault (the spec holds a `vault:` reference), never answered back, and never shown again in a dialog ("leave empty to keep").
- A bucket is a kind of storage of `system.files` (`src/storage-type.ts`, the type `s3`): the explorer's Mount buttons and Settings › Files › Mounts mount and configure one with the form made of its parameters.
- A Cloudflare R2 bucket is a kind of its own, `r2`, over the same backend. Its form asks for the account ID (or the S3 API address the Cloudflare dashboard shows, which a bucket in the EU jurisdiction needs), the bucket, an optional folder in it, and the key of an R2 API token.
- `AddConnection` mounts a bucket, asking with that form unless all fields are given, then lists it once and answers the connection with its `status`; `EditConnection` changes one, and needs the secret key again when the endpoint, bucket, folder or key id change; `RemoveConnection` unmounts it; `TestConnection` lists the bucket once with the stored key; `ListConnections` answers every connection without its secret.
- The view object `storages` (`STORAGES_VIEW`): a page to add, test, edit and remove connections. Its menu item is in View.
- Why a storage does not answer is said in plain words with what to change (`src/reasons.ts`: wrong keys, a clock that is off, no such bucket, a key that may not list it, another region, no answer), in the notifications and on the page, where what S3 said stands beneath it. A command's `status.error` stays what S3 said.
- The storages page's tab takes its title and icon from its view type.
- `./backend`: importing it registers the `s3` files backend (`@statewalker/webrun-files-s3` over `@aws-sdk/client-s3`); also `describeS3Error` and `installDomParser` (a DOMParser for a Worker, which the AWS SDK's browser XML parser needs).

## Requires

- `@statewalker/system.files` (`ProjectFiles`, the Mounts), `@statewalker/system.workbench` (`Workbench`, its dialogs and notes), `@statewalker/system.l10n` (`L10n`); the runtime's `Views` and `Vault`. From `@statewalker/system.explorer` it takes only `FilesRefreshed`.
- `@statewalker/core.sdk` (with `./a2ui`), `@statewalker/core.host` (`registerFilesBackend`, for `./backend`).
- `@statewalker/webrun-files-s3`, `@aws-sdk/client-s3`.

## Use

```ts
import "@statewalker/system.s3/backend";
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import s3 from "@statewalker/system.s3";
import { ListConnections, ShowStorages } from "@statewalker/system.s3/api";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, withServer(files, filesServer), s3]);
await app.run(ShowStorages); // { surfaceId: "storages" }
await app.run(ListConnections); // { connections: [] }
```

Adding a connection stores its key in the user's vault, which the page unlocks; in a test application without a page, `AddConnection` throws. An application includes the fragment by listing `system.s3` in `Application.fragments`, and enables the backend on every host in its `src/hosts/backends.ts` with `import "@statewalker/system.s3/backend"` (as `apps/files` does).

## Test

- `tests/contract.test.ts`: the fragment and its api, its commands under its id.
- `tests/s3.test.ts`: importing `./backend` registers `s3`; a spec without a connection is refused with the reason; an S3 error reads as one line; the DOMParser stand-in reads a listing S3 answers.
- `tests/storage-type.test.ts`: the kinds S3 and R2; R2's address from an account ID or a whole address, the connection it makes, and its form's texts in every language.
- `tests/reasons.test.ts`: each mistake, answered by a server as S3 does and opened through the backend, is told apart, also when the storage worked at first; the words name the bucket and the address, in the notification and on the page.
- `tests/dom-parser.test.ts`: the AWS SDK's browser XML parser, over the DOMParser stand-in, reads S3's answers as its Node parser does, and reports bad XML.
- `tests/files-app-data.test.ts`: the data the old `apps/files` left in a browser carried over on the page's first start: the Browser Storage's files into a storage mounted as `browser`, its settings to the platform's keys, each S3 connection added again (its secret key asked again), each part marked once done.

Mounting a bucket runs in `apps/files/tests/user-mounts.test.ts`. All on Node: `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`system.explorer`](../system.explorer), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/files`](../../apps/files).
<!-- layer:end -->
