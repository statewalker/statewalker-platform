# @statewalker/fragment.pdf

The fragment `org.statewalker.pdf`, split out of `apps/platform-model`. PROTOTYPE fragment: PDF. Opens `application/pdf` resources in a PDF viewer. Two halves: - views.ts (runs in the app runtime): the "editor" view, a surface with a `PdfViewer`; - client.ts (runs in the page): `PdfViewer` itself, on EmbedPDF.

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S10).
