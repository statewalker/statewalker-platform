// Node's module hooks (module.register) for fragment archives: the host's import map. A bare
// import (`@statewalker/core.kernel`, React) from a module of the fragment store resolves as if the
// host itself imported it, so every fragment shares the host's single copy of each package.
let store;
let host;

export function initialize(data) {
  store = data.store; // URL prefix of the fragment store
  host = data.host; // a module URL of the host: bare imports resolve from there
}

const bare = (s) => !/^(\.{0,2}\/|[a-z][a-z0-9+.-]*:)/i.test(s);

export async function resolve(specifier, context, next) {
  if (context.parentURL?.startsWith(store) && bare(specifier))
    return next(specifier, { ...context, parentURL: host });
  return next(specifier, context);
}
