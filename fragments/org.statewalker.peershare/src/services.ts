// The rules of a Sharer's Services, pure (sandclaw's peershare.share SharerManager): which
// targets each kind may share (httpeers-share's `checkServiceTarget`), unique ids made from
// names, and exactly one Default while there is any Service.

import { checkServiceTarget } from "@statewalker/httpeers-share";
import {
  type Refusal,
  SERVICE_KINDS,
  type ServiceDraft,
  type ServiceKind,
  type SharedService,
  type Sharer,
} from "./api.js";

export class Refused extends Error {
  readonly reason: Refusal;
  constructor(reason: Refusal) {
    super(reason);
    this.reason = reason;
  }
}

export type { Refusal } from "./api.js";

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

/** A name is used once, whatever its case: Guests tell the Services apart by it. */
const nameFree = (services: readonly SharedService[], name: string, id?: string) => {
  const same = (s: SharedService) => s.name.trim().toLowerCase() === name.toLowerCase();
  if (services.some((s) => s.id !== id && same(s))) throw new Refused("name-taken");
};

/** Adds a Service; the first one is the Default whatever the draft says. */
export function add(sharer: Sharer, input: ServiceDraft): { sharer: Sharer; id: string } {
  const draft = checked(input);
  nameFree(sharer.services, draft.name);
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
  nameFree(sharer.services, draft.name, id);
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

/** Puts a removed Service back, under its id where that is free: paused when it was, and the Default
 * when it was. */
export function restore(sharer: Sharer, removed: SharedService): Sharer {
  const { sharer: with_, id } = add(sharer, { ...removed, isDefault: removed.isDefault });
  const own = with_.services.some((s) => s.id === removed.id) ? id : removed.id;
  return {
    ...with_,
    services: with_.services.map((s) =>
      s.id === id ? { ...s, id: own, enabled: removed.enabled } : s,
    ),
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
