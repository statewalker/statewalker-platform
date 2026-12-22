// The Share a service / Edit form, after statewalker-sandbox's peershare-ui-protos
// (sharer-services.tsx and model.ts `validateDraft`): a name and an address. Where the Service is
// follows from its address, so the Sharer is not asked, and what is wrong is said by its field,
// before the form closes. The runtime checks the draft again by the same rules (src/services.ts).

import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from "@statewalker/core.ui.view-shadcn";
import { checkServiceTarget } from "@statewalker/httpeers-share";
import { useId, useState } from "react";
import type { ServiceKind, SharedService } from "../src/api.js";
import { type Labels, say } from "./guest-screens.js";

export interface Draft {
  id?: string;
  name: string;
  target: string;
  isDefault: boolean;
}

/** What is wrong with a draft, as the texts' keys, by field; or the kind its address has. */
export type DraftCheck = { kind: ServiceKind } | { name?: string; target?: string };

/** Local addresses go through the local proxy; anything else is a website. */
export function kindOf(target: string): { kind: ServiceKind } | { target: string } {
  if (checkServiceTarget("bridged", target).ok) return { kind: "bridged" };
  const site = checkServiceTarget("direct", target);
  if (site.ok) return { kind: "direct" };
  return {
    target:
      site.reason === "needs-https" || site.reason === "needs-domain-name"
        ? `form.${site.reason}`
        : "form.not-a-url",
  };
}

export function checkDraft(d: Draft, services: readonly SharedService[]): DraftCheck {
  const name = d.name.trim().toLowerCase();
  const taken = services.some((s) => s.id !== d.id && s.name.trim().toLowerCase() === name);
  const target = kindOf(d.target.trim());
  if (name && !taken) return target;
  return {
    name: name ? "form.name-taken" : "form.needs-name",
    ...("target" in target ? target : {}),
  };
}

export interface ServiceFormProps {
  draft: Draft;
  /** The Services there are: a name is used once. */
  services: readonly SharedService[];
  labels: Labels;
  onSave(d: Draft & { kind: ServiceKind }): void;
  onCancel(): void;
}

export function ServiceForm({ draft, services, labels, onSave, onCancel }: ServiceFormProps) {
  const [d, setD] = useState(draft);
  // said once the Sharer tries to save, then kept right as the fields change
  const [tried, setTried] = useState(false);
  const id = useId();
  const check = checkDraft(d, services);
  const errors = tried && !("kind" in check) ? check : {};
  const kind = kindOf(d.target.trim());
  const error = (field: "name" | "target") =>
    errors[field] ? (
      <p id={`${id}-${field}-error`} role="alert" className="text-xs text-destructive">
        {say(labels, errors[field])}
      </p>
    ) : null;
  const invalid = (field: "name" | "target") =>
    errors[field] ? { "aria-invalid": true, "aria-describedby": `${id}-${field}-error` } : {};
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{say(labels, draft.id ? "services.edit" : "services.add")}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            if ("kind" in check)
              onSave({ ...d, name: d.name.trim(), target: d.target.trim(), kind: check.kind });
          }}
        >
          <Label htmlFor={`${id}-name`}>{say(labels, "services.name")}</Label>
          <Input
            id={`${id}-name`}
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
            {...invalid("name")}
          />
          {error("name")}
          <Label htmlFor={`${id}-target`}>{say(labels, "services.address")}</Label>
          <Input
            id={`${id}-target`}
            value={d.target}
            placeholder="http://localhost:5173"
            onChange={(e) => setD({ ...d, target: e.target.value })}
            {...invalid("target")}
          />
          {error("target") ?? (
            <p className="text-xs text-muted-foreground" data-testid="service-kind">
              {say(labels, "kind" in kind ? `services.kind.${kind.kind}` : "services.address.hint")}
            </p>
          )}
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-default`}
              checked={d.isDefault}
              onCheckedChange={(v) => setD({ ...d, isDefault: v === true })}
            />
            <Label htmlFor={`${id}-default`}>{say(labels, "services.default")}</Label>
          </div>
          <p className="text-xs text-muted-foreground">{say(labels, "services.default.hint")}</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              {say(labels, "services.cancel")}
            </Button>
            <Button type="submit">{say(labels, "services.save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
