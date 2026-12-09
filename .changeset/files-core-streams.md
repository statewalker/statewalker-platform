---
"@statewalker/files.core": minor
---

Byte streams over a FilesApi: `streamOf` turns a FilesApi read into a `ReadableStream` pulled one chunk at a time (chunks of at most 1 MiB), `chunksOf` turns a `ReadableStream` into the chunks a FilesApi writes, and `isByteStream` recognises one. The files fragment's `read` and `write` commands use them for their new `stream` form.
