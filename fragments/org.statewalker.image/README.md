# @statewalker/fragment.image

Opens image files (PNG, JPEG, GIF and WebP) in a viewer that shows the image and its size, and gives each image two more views: its metadata as JSON and a smaller thumbnail. The explorer shows its format, dimensions and a preview in its details. It has no commands and no server part: only views of a file, and a client half that draws the viewer's image.

## Provides

<!-- provides:begin (pnpm run docs) -->
**View types**

`org.statewalker.image/viewer`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.image/meta` | resource | image/png, image/jpeg, image/gif, image/webp | `meta` |
| `org.statewalker.image/thumbnail` | resource | image/png, image/jpeg, image/gif, image/webp | `thumb` |
| `org.statewalker.image/viewer` | resource | image/png, image/jpeg, image/gif, image/webp | `editor` |
| `system.files/file-fields` | workspace | any |  |
| `system.files/file-preview` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `ImageViewer`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter)
<!-- provides:end -->

- `resource+meta://<project>/<path>` (the `MetaView` token in `/api`): `{ mime: "application/json", body: { format, width, height } }`. The width and height are read from the image's header (0 when it does not hold them).
- `resource+thumb://<project>/<path>?w=128` (`ThumbView`): a PNG decoded, scaled to that width and encoded as a JPEG (`image/jpeg`). A JPEG, GIF or WebP is not decoded: its thumbnail is the text `"<FORMAT> image"`. The PNG decoder handles 8-bit, non-interlaced PNGs and refuses others by name.
- The viewer (the view type `org.statewalker.image/viewer`, the resource's editor): the file's path as its title, "PNG image, 4 × 2", and the image itself, named by its `uri` (with its `mime`), never its bytes: values on the wire stay small, and large content travels by reference. It is what system.files' `OpenResource` opens for an image.
- Other fragments work on parts of an image (`ImageTools` in `/api`, entries beside one another): `tools(mime)` gives the buttons for an image of that kind. With one, the viewer has **Mark areas**: the person draws boxes, and a button runs its command with `{ file, areas, choose: true }`, the areas in the image's pixels from its upper left corner. `org.statewalker.image-tools` does so.
- In the explorer (`system.files`' `FileFields` and `FilePreview`): an image's details show its format, its dimensions and, up to 20 MB, the image itself, named by its `uri`.
- Each view checks the caller's rights on the file through system.files: a stranger opens nothing.
- The client half (`client/client.tsx`) defines `ImageViewer`: it reads the image's bytes through the runtime's content route, as the page's member, and shows them from a blob URL, as org.statewalker.pdf does. The view's `rev`, a hash of the bytes, changes when the file does, so the page reads it again; a stand-in that is not an image a browser draws has no `uri`, and draws nothing. While it reads it says "Loading the image…"; a read that fails or finds nothing says "The image could not be read." Both texts come translated in the view's `labels` (de, fr, ru in `org.statewalker.image.l10n`).

## Requires

- `@statewalker/system.files` (`FileContent`, the file's bytes) and `@statewalker/system.l10n` (`L10n`, the viewer's texts).
- `@statewalker/core.sdk` (with `./a2ui`), and `jpeg-js` to encode thumbnails. The client half draws with `@statewalker/core.ui.view-shadcn` in `@statewalker/core.shell.browser`'s tree (webrun-views-react), React being the page's. PNGs are inflated with the host's `DecompressionStream`, so it runs on every host.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import image from "@statewalker/fragment.image";

// a 4 × 2 red PNG, base64
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGP4z8AARwzIHABvqgf5gNwAKAAAAABJRU5ErkJggg==";
const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  image,
], { owner: "alice" });
await app.run(WriteFile, { uri: "resource://notes/pic.png", base64: PNG });
await app.host.api("runtime", app.runtime, "open", "resource+meta://notes/pic.png");
// { mime: "application/json", body: { format: "PNG", width: 4, height: 2 } }
await app.run(OpenResource, { uri: "resource://notes/pic.png" }); // { surfaceId } of its viewer
```

An application includes it by listing `org.statewalker.image` in its `Application.fragments`, as the files and chat applications do.

## Test

- `tests/contract.test.ts`: the fragment's id is its api's `ID`; any client half and assets it declares are in the package.
- `tests/size.test.ts`: the sizes read from GIF, JPEG and WebP headers, and none from one cut short.
- `tests/app.test.ts`, on its own test application (`system.l10n`, `system.workbench`, `system.files` and the fragment, Node): a PNG's metadata and its JPEG thumbnail as renditions, and a text stand-in ("PNG 1024x768") described; an image opens in its viewer with its size and its `uri`, no bytes in its model, and a write to the file gives it a new `rev`; a stranger opens no image.
- `tests/client.test.tsx` (jsdom): the fragment declares `ImageViewer` and its client half registers it; the viewer reads the image through the content route and shows it from a blob URL, revoked when it goes; a new `rev` of the same file is read again; a stand-in with no image draws nothing; a read that fails says so.
- The viewer and the thumbnail also run in `apps/files/tests`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.files`](../system.files), [`system.l10n`](../system.l10n).
- Used by: [`org.statewalker.image-tools`](../org.statewalker.image-tools), [`apps/chat`](../../apps/chat), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/research`](../../apps/research).
<!-- layer:end -->
