// The rules of a Sharer's Services, pure (sandclaw's peershare.share SharerManager): which
// targets each kind may share (httpeers-share's `checkServiceTarget`), unique ids made from
// names, and exactly one Default while there is any Service.

import { checkServiceTarget } from "@statewalker/httpeers-share";
import {
  SERVICE_KINDS,
  type ServiceDraft,
  type ServiceKind,
  type SharedService,
  type Sharer,
} from "./api.js";

/** Why a draft is refused: a key of the fragment's texts (`refusal.<reason>`). */
export type Refusal =
  | "needs-name"
  | "unknown-kind"
  | "unknown-service"
  | "not-a-url"
  | "not-http"
  | "needs-https"
  | "needs-domain-name"
  | "local-needs-bridge"
  | "remote-is-direct"
  | "not-local";

export class Refused extends Error {
  readonly reason: Refusal;
  constructor(reason: Refusal) {
    super(reason);
    this.reason = reason;
  }
}

export const EMPTY: Sharer = { name: "", services: [] };

const isKind = (kind: string): kind is ServiceKind =>
  (SERVICE_KINDS as readonly string[]).includes(kind);

/** The draft, trimmed, or the reason it cannot be shared. */
export function checked(draft: ServiceDraft): ServiceDraft {
  const name = String(draft.name ?? "").trim();
  const target = String(draft.target ?? "").trim();
  if (name === "") throw new Refused("needs-name");
  const kind = String(draft.kind ?? "");
  if (!isKind(kind)) throw new Refused("unknown-kind");
  const check = checkServiceTarget(kind, target);
  if (!check.ok) throw new Refused(check.reason);
  return {
    name,
    kind,
    target,
    ...(draft.isDefault === undefined ? {} : { isDefault: Boolean(draft.isDefault) }),
  };
}

/** `Dev server` -> `dev-server`; `-2`, `-3`… when taken. */
export function uniqueId(name: string, services: readonly SharedService[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "service";
  let id = base;
  for (let n = 2; services.some((s) => s.id === id); n++) id = `${base}-${n}`;
  return id;
}

const withDefault = (services: SharedService[], id: string) =>
  services.map((s) => ({ ...s, isDefault: s.id === id }));

const found = (sharer: Sharer, id: string) => {
  const service = sharer.services.find((s) => s.id === id);
  if (!service) throw new Refused("unknown-service");
  return service;
};

/** Adds a Service; the first one is the Default whatever the draft says. */
export function add(sharer: Sharer, input: ServiceDraft): { sharer: Sharer; id: string } {
  const draft = checked(input);
  const id = uniqueId(draft.name, sharer.services);
  const isDefault = draft.isDefault === true || sharer.services.length === 0;
  const service: SharedService = {
    id,
    name: draft.name,
    kind: draft.kind,
    target: draft.target,
    enabled: true,
    isDefault,
  };
  const services = [...sharer.services, service];
  return { sharer: { ...sharer, services: isDefault ? withDefault(services, id) : services }, id };
}

/** Changes a Service's name, kind and target (its id stays). The Default switch: on takes the
 * Default from every other Service, off hands it to the first other one. */
export function edit(sharer: Sharer, id: string, input: ServiceDraft): Sharer {
  const draft = checked(input);
  const old = found(sharer, id);
  let services = sharer.services.map((s) =>
    s.id === id ? { ...old, name: draft.name, kind: draft.kind, target: draft.target } : s,
  );
  if (draft.isDefault === true) services = withDefault(services, id);
  else if (draft.isDefault === false && old.isDefault) {
    const next = services.find((s) => s.id !== id);
    if (next) services = withDefault(services, next.id);
  }
  return { ...sharer, services };
}

/** Removes a Service; a removed Default passes to the first one left. */
export function remove(sharer: Sharer, id: string): Sharer {
  const removed = found(sharer, id);
  const services = sharer.services.filter((s) => s.id !== id);
  const first = services[0];
  return {
    ...sharer,
    services: removed.isDefault && first ? withDefault(services, first.id) : services,
  };
}

export function toggle(sharer: Sharer, id: string, enabled: boolean): Sharer {
  found(sharer, id);
  return {
    ...sharer,
    services: sharer.services.map((s) => (s.id === id ? { ...s, enabled } : s)),
  };
}

export function setDefault(sharer: Sharer, id: string): Sharer {
  found(sharer, id);
  return { ...sharer, services: withDefault(sharer.services, id) };
}
