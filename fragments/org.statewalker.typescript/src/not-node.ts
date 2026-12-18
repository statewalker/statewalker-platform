// TypeScript makes its `sys` (files, the console, the OS) as it evaluates, when it thinks it runs on
// Node, which a Worker's bundle fools it into (the bundler's `require`, workerd's `process`); it
// then calls Node's modules the Worker does not have. The language service never uses `sys` (its
// host is ./service.ts), so while TypeScript evaluates it is told it is in a browser:
// `process.browser`, or, where `process` takes no new property, no `process` at all. `hideNode`
// returns what puts it back.

type Process = { browser?: unknown };

export function hideNode(): () => void {
  const g = globalThis as { process?: Process };
  const p = g.process;
  if (!p) return () => undefined;
  const before = { value: p.browser, own: Object.hasOwn(p, "browser") };
  try {
    p.browser = true;
  } catch {
    // a frozen process
  }
  if (p.browser === true)
    return () => {
      try {
        if (before.own) p.browser = before.value;
        else delete p.browser;
      } catch {
        // left as TypeScript found it
      }
    };
  try {
    g.process = undefined;
  } catch {
    // nothing to do: TypeScript's own check decides
  }
  return () => {
    try {
      g.process = p;
    } catch {
      // left as TypeScript found it
    }
  };
}
