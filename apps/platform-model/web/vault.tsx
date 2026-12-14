// PROTOTYPE: the page's vault. The user's vault is stored sealed in their profile; this page holds
// its key once the person gives the password, and answers its runtime's requests (seal a secret,
// unseal one) over the page's storage connection (web/page-storages.ts). The password is asked
// here, in the page: it never reaches the runtime. The key stays in memory until a reload or
// File > Lock Vault.

import { useState, useSyncExternalStore } from "react";
import { vaultAgent } from "../src/vault/vault-client.ts";
import { Button } from "./ui/button.tsx";
import { Dialog } from "./ui/dialog.tsx";
import { Input, Label } from "./ui/input.tsx";
import { useT } from "./workbench.tsx";

interface Prompt {
  create: boolean;
  answer(password: string | undefined): void;
}

let prompt: Prompt | undefined;
const listeners = new Set<() => void>();
const show = (next: Prompt | undefined) => {
  prompt = next;
  for (const l of listeners) l();
};

/** The vault this page holds: asks the person for the password when the runtime needs it. */
export const pageVault = vaultAgent(
  ({ create }) =>
    new Promise<string>((resolve, reject) =>
      show({
        create,
        answer(password) {
          show(undefined);
          if (password) resolve(password);
          else reject(new Error("The vault stays locked"));
        },
      }),
    ),
);

/** The password dialog, while the runtime waits for the vault. */
export function VaultDialog() {
  const t = useT();
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => prompt,
  );
  const [password, setPassword] = useState("");
  if (!current) return null;
  const done = (value: string | undefined) => {
    setPassword("");
    current.answer(value);
  };
  return (
    <Dialog
      title={
        current.create
          ? t("page.vault.createTitle", "Create Your Vault")
          : t("page.vault.unlockTitle", "Unlock Your Vault")
      }
      description={
        current.create
          ? t(
              "page.vault.createMessage",
              "Your secrets (storage keys) are kept sealed in your profile. Choose the password that opens them; it stays in this browser.",
            )
          : t("page.vault.unlockMessage", "The app needs a secret from your vault.")
      }
      onEscape={() => done(undefined)}
      footer={
        <>
          <Button variant="outline" onClick={() => done(undefined)}>
            {t("page.vault.cancel", "Cancel")}
          </Button>
          <Button data-primary onClick={() => done(password)} disabled={!password}>
            {current.create ? t("page.vault.create", "Create") : t("page.vault.unlock", "Unlock")}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (password) done(password);
        }}
      >
        <Label htmlFor="vault-password">{t("page.vault.password", "Vault password")}</Label>
        <Input
          id="vault-password"
          type="password"
          autoComplete={current.create ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </form>
    </Dialog>
  );
}
