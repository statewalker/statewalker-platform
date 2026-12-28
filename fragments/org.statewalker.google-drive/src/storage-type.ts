// What mounting a folder of Google Drive asks for, the spec the answers make, and why it does not
// open, said with what to change.

import { isVaultRef } from "@statewalker/core.sdk";
import type { StorageType } from "@statewalker/system.files/api";
import { driveAccessToken } from "@statewalker/webrun-files-gdrive";
import { BACKEND, type GoogleDriveSpec } from "./api.js";

/** A folder's id, from the id itself or from the folder's address in Drive ("" for My Drive);
 * undefined for neither. */
export function folderIdOf(value: unknown): string | undefined {
  const text = String(value ?? "").trim();
  if (/^https:\/\/drive\.google\.com\/drive\/(u\/\d+\/)?my-drive\b/.test(text)) return "";
  const id =
    /^https:\/\/drive\.google\.com\/.*?(?:\/folders\/|[?&]id=)([\w-]+)/.exec(text)?.[1] ?? text;
  return /^[\w-]*$/.test(id) ? id : undefined;
}

/** Whether `secret` is one of the credentials files the backend takes. */
function isCredentials(secret: string): boolean {
  try {
    driveAccessToken(secret);
    return true;
  } catch {
    return false;
  }
}

export const storageType: StorageType = {
  id: "gdrive",
  title: "Google Drive",
  icon: "cloud",
  help: "A folder of Google Drive or a shared drive. Google Docs, Sheets and Slides are not shown.",
  order: 65,
  backend: BACKEND,
  parameters: [
    {
      name: "folder",
      label: "Folder",
      placeholder: "https://drive.google.com/drive/folders/…",
      help: "The folder's address in Google Drive. Leave empty for the whole drive.",
    },
    {
      name: "secret",
      label: "Google credentials (JSON)",
      type: "password",
      required: true,
      help: "The whole JSON file: a service account's key (share the folder with its address; it can create files only in a shared drive), or an authorized user's, with a refresh token.",
    },
  ],
  async validate({ folder, secret }, ctx) {
    if (folderIdOf(folder) === undefined)
      return {
        name: "folder",
        message: await ctx.t("invalid.folder", "This is not a Google Drive folder's address."),
      };
    if (!isVaultRef(secret) && !isCredentials(String(secret)))
      return {
        name: "secret",
        message: await ctx.t(
          "invalid.secret",
          "This is not a service account's key or an authorized user's credentials. Paste the whole JSON file.",
        ),
      };
    return undefined;
  },
  toSpec: ({ folder, secret }) => ({ backend: BACKEND, folder: folderIdOf(folder) ?? "", secret }),
  fromSpec(spec) {
    const { folder = "", secret = "" } = spec as Partial<GoogleDriveSpec>;
    return { folder, secret };
  },
  describe: ({ folder }) => `google drive: ${folder || "/"}`,
  async explain(ctx, _, error) {
    if (/\bGoogle refused the credentials\b/.test(error))
      return ctx.t(
        "reason.secret",
        "Google refused the credentials: they are wrong, were withdrawn or have expired.",
      );
    if (/\baccessNotConfigured\b/.test(error))
      return ctx.t(
        "reason.api-off",
        "The Google Drive API is off in the credentials' Google Cloud project. Turn it on there.",
      );
    if (/\bnotFound\b/.test(error))
      return ctx.t(
        "reason.folder",
        "Google Drive has no such folder for these credentials. Share it with the service account's address.",
      );
    if (/\bstorageQuotaExceeded\b/.test(error))
      return ctx.t(
        "reason.quota",
        "There is no room left in this drive. A service account has none of its own: use a shared drive.",
      );
    if (/\b(insufficientPermissions|insufficientFilePermissions|forbidden)\b/.test(error))
      return ctx.t("reason.rights", "These credentials may not use this folder.");
    if (
      /fetch failed|Failed to fetch|Load failed|NetworkError|Network connection lost|\b(ENOTFOUND|ECONNREFUSED|ETIMEDOUT)\b/i.test(
        error,
      )
    )
      return ctx.t("reason.silent", "No answer from Google Drive.");
    return error;
  },
};
