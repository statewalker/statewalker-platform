# @statewalker/fragment.image

The image fragment (id `org.statewalker.image`): views of image resources (the image itself, its size, a thumbnail), decoded with jpeg-js where no browser decodes them; no server half.

## Provides

- For `image/png`, `image/jpeg`, `image/gif` and `image/webp`:
  - the view `MetaView` (`resource+meta://…`, the image's format, width and height as JSON);
  - the view `ThumbView` (`resource+thumb://…?w=128`, a smaller image);
  - an `Editor`, the view type `org.statewalker.image/viewer`, which shows the image.
- No commands, settings, server half or client half: its viewer uses the page's basic components.

## Requires

- `@statewalker/system.files` (`FileContent`, the bytes), `@statewalker/system.l10n` (`L10n`).
- `@statewalker/core.kernel`, `@statewalker/core.a2ui`, `jpeg-js` (decoding and the thumbnail's JPEG).
- The tokens in its `requires`: `FileContent`, `L10n`.

## Use

An application lists it in its catalog; an image then opens in its viewer, and `resource+thumb://<project>/<path>?w=128` gives a thumbnail.

## Test

`tests/contract.test.ts`: the fragment and its api, every command the api names under the fragment, its client half and assets in the package. The viewer and the thumbnail run in `apps/platform-model/test/editors.test.ts` and `runtime.test.ts`. `pnpm test`.
