// PROTOTYPE: the vault's password dialog. The page's vault (@statewalker/core.shell.browser's
// pageVault) holds the key once the person gives the password here, or uses the passkey this
// browser remembers for it (statewalker-root#831, N8); it never reaches the runtime. The key stays
// in memory until a reload or File > Lock Vault.

import { Button, Checkbox, Input, Label } from "@statewalker/core.ui.view-shadcn";
import { useState, useSyncExternalStore } from "react";
import { type VaultUnlock, vaultPrompts } from "../vault/index.js";
import { Dialog } from "./dialog.js";
import { useT } from "./workbench.js";

/** The password dialog, while the runtime waits for the vault. */
export function VaultDialog() {
  const t = useT();
  const current = useSyncExternalStore(vaultPrompts.subscribe, vaultPrompts.current);
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [remember, setRemember] = useState(false);
  if (!current) return null;
  const done = (value: VaultUnlock | undefined) => {
    setPassword("");
    setRepeated("");
    setRemember(false);
    current.answer(value);
  };
  const give = () => done(remember ? { password, remember } : { password });
  // nobody can give a new vault's password back: it is typed twice
  const differ = current.create && repeated !== "" && repeated !== password;
  const ready = !!password && (!current.create || repeated === password);
  const { by, wrong } = current;
  const problem = differ
    ? t("vault.differ", "The two passwords are not the same.")
    : wrong && !password
      ? wrong === "password"
        ? t("vault.wrong", "That is not the password of your vault. Try again.")
        : t("vault.wrongPasskey", "The passkey did not open your vault. Give its password.")
      : undefined;
  return (
    <Dialog
      title={
        current.create
          ? t("vault.createTitle", "Create Your Vault")
          : t("vault.unlockTitle", "Unlock Your Vault")
      }
      description={
        current.create
          ? t(
              "vault.createMessage",
              "Your keys and passwords for other services are kept sealed in your profile. Choose the password that opens them. It stays in this browser, and nobody can give it back to you: keep it safe.",
            )
          : by
            ? t("vault.unlockFor", "“{by}” needs a key you keep in your vault.", { by })
            : t("vault.unlockMessage", "The app needs a key you keep in your vault.")
      }
      onEscape={() => done(undefined)}
      footer={
        <>
          {current.passkey ? (
            <Button variant="secondary" onClick={() => done({ passkey: true })}>
              {t("vault.usePasskey", "Use Passkey")}
            </Button>
          ) : null}
          {/* the form's own button: without one, Enter in a form of two fields does nothing */}
          <Button data-first type="submit" form="vault-form" disabled={!ready}>
            {current.create ? t("vault.create", "Create") : t("vault.unlock", "Unlock")}
          </Button>
          <Button variant="outline" onClick={() => done(undefined)}>
            {t("vault.cancel", "Cancel")}
          </Button>
        </>
      }
    >
      <form
        id="vault-form"
        className="grid gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) give();
        }}
      >
        <Label htmlFor="vault-password">{t("vault.password", "Vault password")}</Label>
        <Input
          id="vault-password"
          type="password"
          autoComplete={current.create ? "new-password" : "current-password"}
          value={password}
          aria-invalid={!!problem && !differ}
          aria-describedby={problem ? "vault-problem" : undefined}
          onChange={(e) => setPassword(e.target.value)}
        />
        {current.create ? (
          <>
            <Label htmlFor="vault-repeat" className="mt-2">
              {t("vault.repeat", "The same password again")}
            </Label>
            <Input
              id="vault-repeat"
              type="password"
              autoComplete="new-password"
              value={repeated}
              aria-invalid={differ}
              aria-describedby={problem ? "vault-problem" : undefined}
              onChange={(e) => setRepeated(e.target.value)}
            />
          </>
        ) : null}
        {problem ? (
          <p id="vault-problem" role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : null}
        {current.canRemember && !current.passkey ? (
          <div className="mt-2 flex items-center gap-2">
            <Checkbox
              id="vault-remember"
              checked={remember}
              onCheckedChange={(v) => setRemember(v === true)}
            />
            <Label htmlFor="vault-remember" className="font-normal">
              {t("vault.remember", "Remember on this device with a passkey")}
            </Label>
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
