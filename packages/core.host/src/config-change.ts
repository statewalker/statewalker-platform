import type { RuntimeConfig } from "./runtime-cell.js";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `now` with what `to` adds to `from` and what it leaves out. */
const list = (from: string[], to: string[], now: string[]) => [
  ...now.filter((x) => to.includes(x) || !from.includes(x)),
  ...to.filter((x) => !from.includes(x) && !now.includes(x)),
];

/** `now` with each key `to` changed of `from`; one `now` has changed too stays as `now` has it. */
function keys<T>(
  from: Record<string, T> = {},
  to: Record<string, T> = {},
  now?: Record<string, T>,
) {
  const result = { ...now };
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)]))
    if (!same(from[key], to[key]) && same(from[key], now?.[key])) {
      if (key in to) result[key] = to[key] as T;
      else delete result[key];
    }
  return now || Object.keys(result).length ? result : undefined;
}

/**
 * A change of the fragments that waited for its code (`from` became `to`), made on the
 * configuration as it is `now`: who may use the runtime, its rules, mounts and revoked tokens may
 * have changed meanwhile, and stay as they are.
 */
export function changed(from: RuntimeConfig, to: RuntimeConfig, now: RuntimeConfig): RuntimeConfig {
  const consent = keys(from.consent, to.consent, now.consent);
  const resolved = keys(from.resolved, to.resolved, now.resolved);
  return {
    ...now,
    overlay: {
      add: list(from.overlay.add, to.overlay.add, now.overlay.add),
      exclude: list(from.overlay.exclude, to.overlay.exclude, now.overlay.exclude),
    },
    ...(consent ? { consent } : {}),
    ...(resolved ? { resolved } : {}),
  };
}
