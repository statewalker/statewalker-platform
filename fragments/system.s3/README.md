# @statewalker/system.s3

The fragment `system.s3`, split out of `apps/platform-model`. PROTOTYPE fragment: s3. apps/files' S3 fragment on this platform: buckets of S3 and S3-compatible stores (AWS, MinIO, RustFS, R2) mounted as projects of the workspace, each a real FilesApi (the host's "s3" backend, @statewalker/core.storage-s3), so every files command works on

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S10).
