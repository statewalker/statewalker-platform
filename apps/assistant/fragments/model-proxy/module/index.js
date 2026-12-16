// The model-proxy fragment's in-process module (statewalker/statewalker-root#736): it contributes
// nothing to the app runtime. Its callers post a model step to the fragment's instance itself, at
// `/runtimes/<user>/<name>/fragments/org.statewalker.model-proxy/next`, which the app runtime
// forwards (statewalker/statewalker-root#813).

/** The commands, as the fragment's contribution snapshot names them: none. */
export const COMMANDS = [];

export function init() {}
