# @statewalker/core.storage-s3

The "s3" files backend on every host: a bucket (under an optional prefix) of S3 or an S3-compatible store as a FilesApi, registered with @statewalker/core.runtime-storage when the package is imported; with a minimal DOMParser for the realms that lack one.

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S9).
