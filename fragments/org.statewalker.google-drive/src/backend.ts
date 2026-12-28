// The "google-drive" files backend (importing it registers it, which an application's host entries
// do): a folder of Google Drive as a FilesApi (@statewalker/webrun-files-gdrive).

import { type FilesBackend, registerFilesBackend } from "@statewalker/core.sdk/files";
import { driveAccessToken, GDriveFilesApi } from "@statewalker/webrun-files-gdrive";
import { BACKEND, type GoogleDriveSpec } from "./api.js";

/** Opens the folder a mount's spec names, checked by one listing: it fails here, with Google's
 * reason, rather than at the first file. */
export const openGoogleDrive: FilesBackend = async (spec) => {
  const { folder, secret } = spec as GoogleDriveSpec;
  if (!secret) throw new Error('The "google-drive" backend needs Google\'s credentials');
  const files = new GDriveFilesApi({
    token: driveAccessToken(secret),
    ...(folder ? { folderId: folder } : {}),
  });
  for await (const _ of files.list("/")) break;
  return files;
};

registerFilesBackend(BACKEND, openGoogleDrive);
