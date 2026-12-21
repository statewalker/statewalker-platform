// Keyed fragment instances (statewalker-root ADR subjects/platform/adr/2026-12-19-keyed-fragment-instances.md,
// statewalker/statewalker-root#954). Besides its instance, `<app runtime>/<fragment id>`, a fragment
// reaches further instances of itself, one per key it chooses (a run, a document): the same server
// methods, their own storage and alarm, in the host's one namespace of fragment instances. Their
// name puts the key after the fragment id with a colon, `<app runtime>/<fragment id>:<key>`: a
// fragment id holds neither "/" nor ":", and a key holds no "/", so the last segment of a name
// always says the fragment and the key.
//
// Only the fragment reaches them: its runtime half (`FragmentLink.instance(key)`) and its own
// instances (`ServerContext.instances`), never the edge or another fragment. The main instance
// keeps their registry: removal, export and import walk it.

/** The longest key a keyed instance takes. */
export const MAX_INSTANCE_KEY = 128;

/** Whether `key` names a keyed instance: a non-empty string of at most `MAX_INSTANCE_KEY`
 * characters, without "/". */
export const isInstanceKey = (key: unknown): key is string =>
  typeof key === "string" && key.length > 0 && key.length <= MAX_INSTANCE_KEY && !key.includes("/");

/** Throws unless `key` names a keyed instance. */
export function checkInstanceKey(key: unknown): asserts key is string {
  if (!isInstanceKey(key))
    throw new Error(
      `${JSON.stringify(key)} is not an instance key (1 to ${MAX_INSTANCE_KEY} characters, no "/")`,
    );
}

/** The name of fragment `fragmentId`'s instance in app runtime `appRuntime`: its main one, or the
 * one keyed `key`. */
export function instanceName(appRuntime: string, fragmentId: string, key?: string): string {
  if (key === undefined) return `${appRuntime}/${fragmentId}`;
  checkInstanceKey(key);
  return `${appRuntime}/${fragmentId}:${key}`;
}

/** What an instance's name says: its app runtime, its fragment and its key (none for the main
 * instance); undefined for a name that is no instance's. */
export function instanceOf(
  name: string,
): { appRuntime: string; fragmentId: string; key?: string } | undefined {
  const slash = name.lastIndexOf("/");
  if (slash <= 0) return undefined;
  const appRuntime = name.slice(0, slash);
  const last = name.slice(slash + 1);
  const colon = last.indexOf(":");
  const fragmentId = colon < 0 ? last : last.slice(0, colon);
  if (!fragmentId || appRuntime.endsWith("/")) return undefined;
  if (colon < 0) return { appRuntime, fragmentId };
  const key = last.slice(colon + 1);
  return isInstanceKey(key) ? { appRuntime, fragmentId, key } : undefined;
}
