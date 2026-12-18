// `node:assert/strict` for this site's tab, the functions the template's scenario uses
// (apps/template/scripts/scenario.ts): site.json `aliases` gives it to the scenario in place of
// Node's, so the scenario the CI runs on every host runs in the page unchanged.

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.hasOwn(rb, k) && same(ra[k], rb[k]));
}

function deepEqual(actual: unknown, expected: unknown, message?: string): void {
  if (!same(actual, expected))
    throw new Error(
      message ?? `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

function equal(actual: unknown, expected: unknown, message?: string): void {
  if (!Object.is(actual, expected))
    throw new Error(
      message ?? `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}

async function rejects(promise: Promise<unknown>, error: RegExp, message?: string) {
  try {
    await promise;
  } catch (e) {
    const text = String((e as Error)?.message ?? e);
    if (!error.test(text)) throw new Error(message ?? `Rejected with "${text}", not ${error}`);
    return;
  }
  throw new Error(message ?? `Expected a rejection matching ${error}`);
}

const assert = { deepEqual, equal, rejects };
export default assert;
export { deepEqual, equal, rejects };
