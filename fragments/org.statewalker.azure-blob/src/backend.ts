// The "azure-blob" files backend (importing it registers it, which an application's host entries
// do): a container, or a folder in it, as a FilesApi (@statewalker/webrun-files-azure).

import { type FilesBackend, registerFilesBackend } from "@statewalker/core.sdk/files";
import { AzureBlobFilesApi } from "@statewalker/webrun-files-azure";
import { type AzureBlobSpec, BACKEND } from "./api.js";
import { credentialsOf } from "./secret.js";

/** Opens the container a mount's spec names, checked by one listing: it fails here, with the
 * service's reason, rather than at the first file. */
export const openAzureBlob: FilesBackend = async (spec) => {
  const { account, container, prefix, endpoint, secret } = spec as AzureBlobSpec;
  if (!account || !container || !secret)
    throw new Error('The "azure-blob" backend needs an account, a container and a secret');
  const files = new AzureBlobFilesApi({
    account,
    container,
    credentials: credentialsOf(secret),
    ...(prefix ? { prefix } : {}),
    ...(endpoint ? { endpoint } : {}),
  });
  for await (const _ of files.list("/")) break;
  return files;
};

registerFilesBackend(BACKEND, openAzureBlob);
