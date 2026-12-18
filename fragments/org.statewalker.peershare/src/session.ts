// The session origins as other fragments reuse them (`@statewalker/fragment.peershare/session`,
// statewalker/statewalker-root#859: the previewer): PeerShare's session shell, opened from a
// page. Browser code: a client half imports it.

export {
  APP_SERVICE_KEY,
  openServiceSession,
  openSession,
  type Session,
  sessionOrigins,
  sessionTemplate,
  withSocketShim,
} from "../client/session.js";
