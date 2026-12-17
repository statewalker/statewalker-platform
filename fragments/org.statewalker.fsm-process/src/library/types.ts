// What a built process module exports (the engine's bundle entry, `buildLibrary`): its triggers,
// handlers by layer, exits, cleanups and scripted stand-ins, and migrations when it has any.
export type ModuleExports = {
  triggers?: Record<string, unknown>;
  handlers?: Record<string, Record<string, unknown>>;
  exits?: Record<string, unknown>;
  cleanups?: Record<string, unknown>;
  scripted?: Record<string, unknown>;
  migrations?: Record<string, unknown>;
};
