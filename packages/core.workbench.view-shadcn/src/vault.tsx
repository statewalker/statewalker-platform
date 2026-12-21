// PROTOTYPE: the vault's password dialog. The page's vault (@statewalker/core.page.browser's
// pageVault) holds the key once the person gives the password here, or uses the passkey this
// browser remembers for it (statewalker-root#831, N8); it never reaches the runtime. The key stays
// in memory until a reload or File > Lock Vault.

import { type VaultUnlock, vaultPrompts } from "@statewalker/core.page.browser";
import { Button, Checkbox, Input, Label } from "@statewalker/core.ui.view-shadcn";
import { useState, useSyncExternalStore } from "react";
import { Dialog } from "./dialog.js";
import { useT } from "./workbench.js";

/** The password dialog, while the runtime waits for the vault. */
export function VaultDialog() {
  const t = useT();
  const current = useSyncExternalStore(vaultPrompts.subscribe, vaultPrompts.current);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  if (!current) return null;
  const done = (value: VaultUnlock | undefined) => {
    setPassword("");
    setRemember(false);
    current.answer(value);
  };
  const give = () => done(remember ? { password, remember } : { password });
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
          {current.passkey ? (
            <Button variant="secondary" onClick={() => done({ passkey: true })}>
              {t("page.vault.usePasskey", "Use Passkey")}
            </Button>
          ) : null}
          <Button data-primary onClick={give} disabled={!password}>
            {current.create ? t("page.vault.create", "Create") : t("page.vault.unlock", "Unlock")}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (password) give();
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
        {current.canRemember && !current.passkey ? (
          <div className="mt-2 flex items-center gap-2">
            <Checkbox
              id="vault-remember"
              checked={remember}
              onCheckedChange={(v) => setRemember(v === true)}
            />
            <Label htmlFor="vault-remember" className="font-normal">
              {t("page.vault.remember", "Remember on this device with a passkey")}
            </Label>
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
