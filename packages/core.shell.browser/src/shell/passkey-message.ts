// What the page says when something went wrong while signing in: a passkey's reasons in the person's
// language, anything else as the host said it.

import { PasskeyError } from "../connection/index.js";
import type { useT } from "./workbench.js";

export function passkeyMessage(t: ReturnType<typeof useT>, e: unknown): string {
  if (!(e instanceof PasskeyError)) return String((e as Error)?.message ?? e);
  return {
    cancelled: t("passkey.cancelled", "No passkey was used."),
    known: t("passkey.known", "This device already has a passkey for your name."),
    other: t("passkey.other", "That passkey does not sign anybody in here. Choose another."),
  }[e.reason];
}
