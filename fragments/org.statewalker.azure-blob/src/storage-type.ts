// What mounting a container of Azure Blob Storage asks for, the spec the answers make, and why it
// does not open, said with what to change.

import { isVaultRef } from "@statewalker/core.sdk";
import type { StorageType } from "@statewalker/system.files/api";
import { type AzureBlobSpec, BACKEND } from "./api.js";
import { isSecret } from "./secret.js";

const folderOf = (value: unknown) => String(value ?? "").replace(/^\/+|\/+$/g, "");
const addressOf = (value: unknown) => String(value ?? "").replace(/\/+$/, "");

export const storageType: StorageType = {
  id: "azure",
  title: "Azure Blob Storage",
  icon: "cloud",
  help: "A container of a Microsoft Azure storage account.",
  order: 60,
  backend: BACKEND,
  parameters: [
    { name: "account", label: "Storage account", required: true, identity: true },
    { name: "container", label: "Container", required: true },
    { name: "prefix", label: "Folder in the container", placeholder: "team/docs" },
    {
      name: "secret",
      label: "Account key or SAS token",
      type: "password",
      required: true,
      help: "In the Azure portal, open the storage account: Access keys, or Shared access signature. A SAS token needs the rights to read, add, create, write, delete and list.",
    },
    {
      name: "endpoint",
      label: "Service address",
      placeholder: "https://<account>.blob.core.windows.net",
      help: "Leave empty for Azure itself.",
      identity: true,
    },
  ],
  async validate({ account, container, secret, endpoint }, ctx) {
    if (!/^[a-z0-9]{3,24}$/.test(String(account)))
      return {
        name: "account",
        message: await ctx.t(
          "invalid.account",
          "An account's name has 3 to 24 lower-case letters and digits.",
        ),
      };
    if (!/^(\$root|\$web|(?=.{3,63}$)[a-z0-9]+(-[a-z0-9]+)*)$/.test(String(container)))
      return {
        name: "container",
        message: await ctx.t(
          "invalid.container",
          "A container's name has 3 to 63 lower-case letters, digits and single dashes.",
        ),
      };
    if (endpoint && !/^https?:\/\/[^/]/.test(String(endpoint)))
      return {
        name: "endpoint",
        message: await ctx.t("invalid.endpoint", "The address must start with https://"),
      };
    if (!isVaultRef(secret) && !isSecret(String(secret)))
      return {
        name: "secret",
        message: await ctx.t(
          "invalid.secret",
          "This is neither an account key nor a SAS token. Copy it whole from the Azure portal.",
        ),
      };
    return undefined;
  },
  toSpec: ({ account, container, prefix, secret, endpoint }) => ({
    backend: BACKEND,
    account,
    container,
    prefix: folderOf(prefix),
    endpoint: addressOf(endpoint),
    secret,
  }),
  fromSpec(spec) {
    // a mount may be declared without them
    const {
      account = "",
      container = "",
      prefix = "",
      endpoint = "",
      secret = "",
    } = spec as Partial<AzureBlobSpec>;
    return { account, container, prefix, endpoint, secret };
  },
  describe(spec) {
    const { account, container, prefix } = spec as AzureBlobSpec;
    return `azure: ${[account, container, prefix].filter(Boolean).join("/")}`;
  },
  async explain(ctx, spec, error) {
    const { account, container, endpoint } = spec as AzureBlobSpec;
    if (/\bContainerNotFound\b/.test(error))
      return ctx.t("reason.container", "There is no container “{container}” in “{account}”.", {
        container,
        account,
      });
    if (
      /\b(AuthorizationPermissionMismatch|AuthorizationResourceTypeMismatch|AuthorizationServiceMismatch)\b/.test(
        error,
      )
    )
      return ctx.t(
        "reason.rights",
        "This SAS token does not allow everything needed: read, add, create, write, delete and list.",
      );
    if (/\bAuthorizationFailure\b/.test(error))
      return ctx.t(
        "reason.refused",
        "“{account}” refuses the request: the key is wrong, or the account's firewall doesn't let this server in.",
        { account },
      );
    if (
      /\b(AuthenticationFailed|NoAuthenticationInformation|InvalidAuthenticationInfo)\b/.test(error)
    )
      return ctx.t(
        "reason.secret",
        "The account key or SAS token is wrong or has expired, or the clock here is off.",
      );
    if (/\bKeyBasedAuthenticationNotPermitted\b/.test(error))
      return ctx.t(
        "reason.keys-off",
        "“{account}” does not accept account keys. Use a SAS token.",
        {
          account,
        },
      );
    if (
      /fetch failed|Failed to fetch|Load failed|NetworkError|Network connection lost|internal error|\b(ENOTFOUND|ECONNREFUSED|ETIMEDOUT)\b/i.test(
        error,
      )
    )
      return ctx.t(
        "reason.silent",
        "No answer from {address}. Check the account's name. If this application runs in your browser, the account must also allow this page's address (CORS).",
        { address: endpoint || `https://${account}.blob.core.windows.net` },
      );
    return error;
  },
};
