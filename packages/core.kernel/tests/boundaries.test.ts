// The model imports only itself and its declared packages: never the runtime, the hosts or an
// app (statewalker-root#759, S2; the app's architecture test held `src/model` to this before).

import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const src = resolve(import.meta.dirname, "../src");
const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"));
// optional peer dependencies count: only the entry that needs them imports them (./valibot)
const declared = new Set(Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }));

test("src imports only its own modules and its declared dependencies", () => {
  const offences: string[] = [];
  for (const file of readdirSync(src).filter((f) => f.endsWith(".ts")))
    for (const m of readFileSync(join(src, file), "utf8").matchAll(
      /^(?:import|export) (?:type )?(?:[^"]*?from )?"([^"]+)"/gms,
    )) {
      const spec = m[1] ?? "";
      const ok = spec.startsWith("./")
        ? !spec.slice(2).includes("/") && spec.endsWith(".js")
        : declared.has(
            spec.startsWith("@")
              ? spec.split("/").slice(0, 2).join("/")
              : (spec.split("/")[0] ?? ""),
          );
      if (!ok) offences.push(`${file} -> ${spec}`);
    }
  expect(offences).toEqual([]);
});
