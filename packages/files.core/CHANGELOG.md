# @statewalker/files.core

## 0.1.0

### Minor Changes

- 52f4f00: First version: the files fragment's pure parts (file URIs, MIME types, editors and default editors, transfers, file panels' order, mounts and the mount-type contract), for browsers, workers and Node.
- 2095b44: Byte streams over a FilesApi: `streamOf` turns a FilesApi read into a `ReadableStream` pulled one chunk at a time (chunks of at most 1 MiB), `chunksOf` turns a `ReadableStream` into the chunks a FilesApi writes, and `isByteStream` recognises one. The files fragment's `read` and `write` commands use them for their new `stream` form.
- 8578b2f: `@statewalker/files.view.react`, first version: the files views as React components over `@statewalker/files.core` (the explorer's tree, the file panel, the file properties, the entry icons and the files' drag payload), with no client API. `@statewalker/files.core` adds `ExplorerModel` (the explorer's state over a composite FilesApi and its mounts) and `listFolder`.
