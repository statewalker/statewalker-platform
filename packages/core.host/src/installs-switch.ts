// Whether a host that can load code runs the fragments an owner installs. workerd, Cloudflare and a
// browser tab give loaded code an isolate that reaches nothing of the server. CellB on Node or Bun
// does not: installed code there reads the server's files and its environment, the keys it signs
// sessions with among them. So on such a server installing is off until its operator, who alone sets
// its environment, turns it on.

/** Set to `on` in the environment of a server on Node or Bun, fragments can be installed there. */
export const INSTALLS_SWITCH = "STATEWALKER_INSTALLS";

export const INSTALLS_OFF = `Installing is off on this server, where a fragment could read the server's files and keys. Its operator turns it on with ${INSTALLS_SWITCH}=on in the server's environment`;

interface Realm {
  process?: { env?: Record<string, string | undefined> };
  WorkerGlobalScope?: unknown;
}

/** A realm that is no Worker's by its own word is a server's process. */
export const installsAllowed = (realm: Realm = globalThis as Realm): boolean =>
  !!realm.WorkerGlobalScope || realm.process?.env?.[INSTALLS_SWITCH] === "on";
