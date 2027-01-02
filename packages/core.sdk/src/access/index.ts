// @statewalker/core.sdk/access: who may do what, without cryptography: the refusal (errors.ts),
// roles and levels (levels.ts), path rules and redaction (paths.ts). What signs and verifies
// tokens is an entry of its own, ./access/tokens (it brings @statewalker/webrun-biscuit), and so
// is a host's word for a proven peer, ./access/peer, and how a person signs in, ./access/sign-in.
export * from "./errors.js";
export * from "./levels.js";
export { chosen, holdsAll, mayHold } from "./masks.js";
export * from "./paths.js";
export {
  agentOf,
  type Files,
  type HeldAgent,
  MAX_WITHIN,
  MAX_WITHIN_LETTERS,
  mayConnect,
  pathOf,
  sameAgent,
  sameAgentAs,
  WITHOUT_COLLECTIONS,
} from "./scope.js";
