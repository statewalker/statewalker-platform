// The storage backends this application enables on every host, beside each host's own (the
// entries import core.host.node/backends, core.host.browser/backends): S3 buckets, from the
// system.s3 fragment, Azure Blob Storage and Google Drive from theirs (statewalker-root#836, ADR minimal-core: no host package imports a
// fragment's backend). The build's per-fragment Workers on Cloudflare import it too.
import "@statewalker/fragment.azure-blob/backend";
import "@statewalker/fragment.google-drive/backend";
import "@statewalker/system.s3/backend";
