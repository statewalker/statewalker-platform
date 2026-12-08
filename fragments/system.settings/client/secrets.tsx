// The fragments' secrets in the settings window (statewalker-root#265): one card per fragment
// declaring secrets on system.profile's `secrets` point, each value entered into the vault.
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@statewalker/ui.view.shadcn";
import { useEffect, useState } from "react";
import type { Settings, SettingsSecrets, SettingsSecretsState } from "../src/index.js";

/** The fragments' secrets as they change, or undefined when the host wired none. */
export function useSecrets(secrets: SettingsSecrets | undefined): SettingsSecretsState | undefined {
  const [state, setState] = useState(() => secrets?.state());
  useEffect(() => secrets?.observe((next) => setState(next)), [secrets]);
  return state;
}

export type SecretsEntry = SettingsSecretsState["fragments"][number];

/**
 * A fragment's declared secrets (statewalker-root#265): each one entered here goes to the vault,
 * under the fragment's namespace, and reaches only its server half. A value is never shown: the
 * card says whether one is set.
 */
export function SecretsCard({
  entry,
  status,
  scope,
  text,
}: {
  entry: SecretsEntry;
  status: SettingsSecretsState["status"];
  scope: ReturnType<SettingsSecrets["of"]>;
  text: Settings["text"];
}) {
  const notice =
    status === "unlocked"
      ? undefined
      : status === "locked"
        ? text("view.secrets.locked", "Unlock the vault to enter secrets.")
        : status === "absent"
          ? text("view.secrets.absent", "Create the vault to enter secrets.")
          : text("view.secrets.corrupt", "The vault cannot be read: secrets cannot be entered.");
  return (
    <Card data-testid="settings-secrets" data-fragment={entry.fragment} data-vault={status}>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {text("view.secrets.title", "Secrets")}: {entry.fragment}
        </CardTitle>
        <CardDescription>
          {text(
            "view.secrets.description",
            "Kept encrypted in the vault, and given only to this fragment's server half.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {notice && (
          <p data-testid="settings-secrets-notice" className="m-0 text-sm text-muted-foreground">
            {notice}
          </p>
        )}
        {entry.secrets.map((secret) => (
          <SecretControl
            key={secret.name}
            id={`secret-${entry.fragment}-${secret.name}`}
            secret={secret}
            enabled={status === "unlocked"}
            scope={scope}
            text={text}
          />
        ))}
      </CardContent>
    </Card>
  );
}

function SecretControl({
  id,
  secret,
  enabled,
  scope,
  text,
}: {
  id: string;
  secret: SecretsEntry["secrets"][number];
  enabled: boolean;
  scope: ReturnType<SettingsSecrets["of"]>;
  text: Settings["text"];
}) {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
      setValue("");
      setProblem(undefined);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  const describedBy = secret.description ? `${id}-description` : undefined;
  return (
    <div className="flex flex-col gap-1.5" data-secret={secret.name} data-set={secret.set}>
      <div className="flex items-center gap-2">
        <Label htmlFor={id}>{secret.title}</Label>
        {secret.set !== undefined && (
          <span data-testid="secret-status" className="text-xs text-muted-foreground">
            {secret.set ? text("view.secrets.set", "Set") : text("view.secrets.unset", "Not set")}
          </span>
        )}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (value !== "") void run(() => scope.put(secret.name, value));
        }}
      >
        <Input
          id={id}
          className="w-64"
          type="password"
          autoComplete="off"
          value={value}
          disabled={!enabled || busy}
          aria-describedby={describedBy}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={!enabled || busy || value === ""}>
          {text("view.secrets.save", "Save")}
        </Button>
        {secret.set && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!enabled || busy}
            onClick={() => void run(() => scope.delete(secret.name))}
          >
            {text("view.secrets.clear", "Clear")}
          </Button>
        )}
      </form>
      {secret.description && (
        <p id={describedBy} className="m-0 text-xs text-muted-foreground">
          {secret.description}
        </p>
      )}
      {problem && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
