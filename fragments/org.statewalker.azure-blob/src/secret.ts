// What a person pastes as an Azure secret: an account key (base64), or a shared access signature,
// alone or as the whole address the portal gives ("https://…?sv=…&sig=…").

import type { AzureBlobCredentials } from "@statewalker/webrun-files-azure";

const signatureOf = (secret: string) => secret.slice(secret.indexOf("?") + 1);

const isSas = (secret: string) => new URLSearchParams(signatureOf(secret)).has("sig");
const isKey = (secret: string) => /^[A-Za-z0-9+/]{40,}={0,2}$/.test(secret);

/** Whether `secret` looks like a key or a signature. */
export const isSecret = (secret: string) => isSas(secret.trim()) || isKey(secret.trim());

export const credentialsOf = (secret: string): AzureBlobCredentials =>
  isSas(secret.trim()) ? { sasToken: signatureOf(secret.trim()) } : { accountKey: secret.trim() };
