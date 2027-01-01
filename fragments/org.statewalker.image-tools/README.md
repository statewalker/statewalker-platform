# @statewalker/fragment.image-tools

Makes new pictures of the ones in a project. It makes photos smaller and converts them between JPEG, PNG and WebP; it cuts, turns and mirrors a picture, hides parts of it, and puts a text or a logo over it; and it copies photos without the place and the camera that are written in them. People start each tool from the menu of a picture in the explorer, or draw boxes on it in its viewer; an assistant or an MCP client calls it as a command. The pictures it is given always stay as they are.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.image-tools/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `convert` | Convert or Shrink Pictures… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `bad-picture`, `print-colours`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `moving`, `bad-size`, `no-gain` |
| `clean` | Copy Pictures without Place and Camera | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `bad-picture`, `print-colours`, `too-large`, `busy`, `not-on-this-host`, `unavailable` |
| `edit` | Cut and Turn a Picture… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `bad-picture`, `print-colours`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `moving`, `no-area`, `no-change` |
| `hide` | Hide Parts of a Picture… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `bad-picture`, `print-colours`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `moving`, `no-area` |
| `watermark` | Add a Watermark to Pictures… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `bad-picture`, `print-colours`, `too-large`, `busy`, `not-on-this-host`, `unavailable`, `moving`, `no-mark`, `no-letters` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `org.statewalker.image/image-tools` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.image-tools/work` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `run`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**The result**

- `convert` (`{ files?, format?, quality?, width?, height?, folder?, choose? }`) writes pictures as `jpeg`, `png` or `webp`, their own format when absent. `quality` is 80 when absent; WebP with 100 loses nothing, and a PNG never does, but for what 16 bits a colour have over 8. `width` and `height` are the most it gets: its sides keep their proportion, and it is never made larger.
- `clean` (`{ files?, folder? }`) copies pictures without what cameras and programs wrote into them. Every pixel stays as it is.
- `edit` (`{ file?, area?, shape?, turn?, mirror?, name?, folder?, choose? }`) keeps an `area` (`{ left, top, width, height }`, in pixels from the upper left corner of the picture as it is shown), or the largest part of a `shape` such as `16:9` from the middle; then turns it to the right, then mirrors it.
- `hide` (`{ file?, areas, cover?, name?, folder?, choose? }`) puts `black` boxes (when absent) or coarse `squares` over areas.
- `watermark` (`{ files?, text?, picture?, place?, size?, strength?, folder?, choose? }`) puts a text or a picture over others: in a corner, in the `middle`, or over the whole (`all`). `size` is its width in percent of the picture's, `strength` how little shines through.
- One picture gets a new file beside it, or in `folder`: "cabin, smaller.png", then "cabin, smaller 2.png"; with another format "cabin.webp". Several get a new folder, each under its own name. No file is ever replaced.
- Of several pictures, those that can't be worked on are left out, and named in `left` with the reason. A picture that is as small as it gets is copied without what the camera wrote. When nothing can be made of any, the call fails, and no folder is left.
- `convert`, `clean` and `watermark` answer each new file with its size in pixels, and the bytes `before` and `after`.
- Without files, a command takes the pictures selected in the explorer. With `choose`, as the menus call it, the person chooses in a dialog first, and is asked again when what they wrote can't be done.

**What stays of a picture**

- It stands as the camera held it (its EXIF turn). A copy made by `clean` still says how it is to be turned, and nothing else; in all others the pixels are turned.
- Its colour profile, so that its colours look the same. What is see-through stays so in PNG and WebP, and becomes white in JPEG.
- The place, the time, the camera, names, comments, small pictures of itself and whatever stands after its end are in no new file, whichever tool made it.
- What is under a black box is not in the file. Coarse squares are the mean colours of what was there: of a short word or number they can give away what it was, so take black boxes for these.
- A JPEG that is only turned or mirrored keeps its pixels: the file says how it is to be shown, as a camera does. One that is cut, or has parts hidden or marked, is written anew in quality 92, so it loses a little. A PNG, and a WebP that had lost nothing, lose nothing, but that a PNG of 16 bits a colour is written with 8 (`clean` keeps its 16).

**What is refused**

- `bad-picture`: a file that is no PNG, JPEG or WebP, or a damaged one. HEIC photos of an iPhone are such files. Of a JPEG that was cut off, what there is of it is used, as browsers do.
- `moving`: a picture that moves. `clean` copies it.
- `print-colours`: a JPEG in the four colours of print (CMYK).
- `too-large`: more than 60 MB or 40 megapixels, or one that takes too long.
- `no-letters`: a text in letters that Roboto lacks. It has Latin, Greek and Cyrillic ones.
- A caller who may not read a file, or may not write in the folder.

**How a picture is opened**

- No picture is trusted. Each is opened in a Worker that the host loads for it, with no binding and no network, and that is ended afterwards. One that makes it run without end, or out of memory, ends that Worker and not the application.
- One is worked on at a time in a process; others wait for a minute or longer, then are told that it is `busy`.

## Requires

- `@statewalker/system.files` (`FileContent`, the explorer's menu and selection), `@statewalker/system.workbench` (the dialogs, the notices, the help) and `@statewalker/system.l10n`.
- `@statewalker/fragment.image`, whose viewer has buttons for the boxes drawn on a picture (`ImageTools`).
- `@statewalker/fragment.pdf-tools` (`./tools`, `./tools-server`, `./tools-worker`): how commands that make new files lend the old ones to a Worker and write what comes back.
- MozJPEG (`@jsquash/jpeg`), libwebp (`@jsquash/webp`), `fast-png`, and `@cantoo/fontkit` with the font Roboto (Apache-2.0). They run in the Worker alone.
- A host with a Worker Loader: workerd, CellB on Node, Bun and in the browser, or Cloudflare. Elsewhere the commands answer `not-on-this-host`.

## Use

```ts
import {
  CleanPictures,
  ConvertPictures,
  EditPicture,
  HideInPicture,
  WatermarkPictures,
} from "@statewalker/fragment.image-tools/api";

const files = ["resource://notes/beach.jpg", "resource://notes/boat.jpg"];
const { folder, files: made } = await ctx.command(ConvertPictures)({
  files,
  format: "webp",
  width: 1600,
}); // resource://notes/Pictures, converted, [{ uri, width, height, before, after }, …]
await ctx.command(CleanPictures)({ files });
await ctx.command(EditPicture)({ file: files[0], shape: "1:1", turn: 90 });
await ctx.command(HideInPicture)({
  file: files[1],
  areas: [{ left: 320, top: 80, width: 200, height: 60 }],
});
await ctx.command(WatermarkPictures)({ files, text: "© Ada Lovelace", place: "bottom-right" });
```

An application includes it by listing `org.statewalker.image-tools` in its `Application.fragments`.

## Test

- `tests/work.test.ts`: what the tools make of a picture's bytes: its pixels, its turn, what is see-through, what the camera wrote, areas and marks; pictures that are damaged, move or are too large.
- `tests/app.test.ts`: the commands on a test application, with the Worker they load: names, folders, pictures left out, the dialogs, the explorer's menu, the viewer's buttons, and who may do what. It runs on Node and inside workerd.
- `tests/contract.test.ts` and `tests/l10n.test.ts`: the contract stands alone, and every text is translated.
- The kitchen sink's scenario converts, cuts, hides a part of, marks and cleans pictures on its hosts.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.image`](../org.statewalker.image), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
