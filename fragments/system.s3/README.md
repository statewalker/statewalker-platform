# @statewalker/system.s3

The S3 core fragment (id `system.s3`): S3 buckets (under an optional prefix) mounted as projects' files, the dialog that adds one, and the "s3" files backend (`./backend`) an application's host entries import.

## Provides

- Commands, `system.s3/<local>`: `add-connection`, `edit-connection`, `remove-connection`, `test-connection`, `list-connections`, `show-storages`. A connection is the project `s3-<id>`, whose storage is `{ backend: "s3", s3: S3Connection }`; its secret key is never answered back.
- The view object `storages` (`STORAGES_VIEW`), of the view type `system.s3/storages`: a page to add, test, edit and remove connections.
- Menus: File › Add S3 Storage…, View › S3 Storages, `+ S3` in the explorer's toolbar, S3 Storages… in Settings.
- Client half `src/client.ts`: what the storages page's tab says (its title and icon).
- `./backend`: importing it registers the `s3` files backend (`@statewalker/webrun-files-s3` over `@aws-sdk/client-s3`, for AWS, MinIO, RustFS, R2); also `describeS3Error` and `installDomParser`.

## Requires

- `@statewalker/system.files` (`ProjectFiles`, the mounts), `@statewalker/system.explorer` (`TITLE_MENU`), `@statewalker/system.workbench`, `@statewalker/system.l10n`.
- `@statewalker/core.kernel`, `@statewalker/core.a2ui`, `@statewalker/core.app-runtime` (`registerFilesBackend`, for `./backend`).
- `@statewalker/webrun-files-s3`, `@aws-sdk/client-s3`.
- The tokens in its `requires`: `ProjectFiles`, `Views`, `Workbench`, `L10n`.

## Use

An application lists the fragment in its catalog and enables the backend on every host in its `src/hosts/backends.ts`:

```ts
import "@statewalker/system.s3/backend";
```

## Test

`tests/contract.test.ts` (the fragment and its api), `tests/s3.test.ts` (`./backend` registers `s3`, a spec without a connection is refused, S3 errors in one line) and `tests/dom-parser.test.ts`. Mounting runs in `apps/platform-model/test/user-mounts.test.ts`. `pnpm test`.
