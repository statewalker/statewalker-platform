// The S3 fragment's in-process module (statewalker/statewalker-root#736): it contributes nothing to
// the app runtime yet. Its client reaches the fragment's instance itself, at
// `/runtimes/<user>/<name>/fragments/org.statewalker.fragment-s3/connections/…` (a FilesApi over
// HTTP), which the app runtime forwards (statewalker/statewalker-root#813).

/** The commands, as the fragment's contribution snapshot names them: none. */
export const COMMANDS = [];

export function init() {}
