// The lunora-todos fragment's in-process module (statewalker/statewalker-root#736): it contributes
// nothing to the app runtime. Lunora's client speaks to the fragment's instance itself, at
// `/runtimes/<user>/<name>/fragments/org.statewalker.lunora-todos/_lunora/…` (its RPC and its
// WebSocket), which the app runtime forwards (statewalker/statewalker-root#813).

/** The commands, as the fragment's contribution snapshot names them: none. */
export const COMMANDS = [];

export function init() {}
