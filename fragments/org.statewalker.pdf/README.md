# @statewalker/fragment.pdf

The PDF fragment (id `org.statewalker.pdf`): opens `application/pdf` resources in a viewer, its client half, on EmbedPDF, which the page's build serves.

## Provides

- An `Editor` for `application/pdf` (`.pdf`): the view type `org.statewalker.pdf/viewer`, a surface with a `PdfViewer` (`uri`, `name`).
- Client half `src/client.ts`: `PdfViewer`, which reads the document's bytes through the runtime's content route and draws them with EmbedPDF (its toolbar, thumbnails, search and zoom). EmbedPDF is imported on the first PDF opened, from `build/vendor/embedpdf`; nothing comes from a CDN.
- No commands, settings or server half.

## Requires

- `@statewalker/system.files` (`FileContent`), `@statewalker/core.kernel`, `@statewalker/core.a2ui`.
- The token in its `requires`: `FileContent`.
- The page's build copies `@embedpdf/snippet` and its PDFium wasm to `build/vendor/embedpdf` (`@statewalker/devkit.app-shell.node`'s `vendor` option).

## Use

An application lists it in its catalog and vendors EmbedPDF in its build. A runtime without it opens a PDF in the plain text editor, like any unknown type.

## Test

`tests/contract.test.ts`: the fragment and its api, its client half and assets in the package. It is installed with the others in `apps/platform-model/test/lifecycle.test.ts`. `pnpm test`.
