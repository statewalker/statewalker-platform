// The files a bundled package names beside its own modules, in the page's build:
//   new Worker(new URL("./worker.js", import.meta.url), …)   a worker: built as an entry of the page
//   new URL("engine.wasm", import.meta.url)                  a WebAssembly module: copied, as is a
//                                                            font or a stylesheet, which may be
//                                                            named by its package ("x/styles.css")
//   new URL("x/dist/x-worker.mjs", import.meta.url)          a worker that its package built whole,
//                                                            and makes itself: copied
// Each is written to chunks/ and named, relative to the chunk that asks for it, by its hashed file.
// Bundled as they are, those URLs would point beside the chunk, where nothing is. A page loads such
// a file only when the code that names it runs.

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import type { Plugin } from "rolldown";

const WORKER =
  /new Worker\(\s*(?:\/\*[^*]*\*\/\s*)?new URL\(\s*(["'])([^"']+\.m?js)\1\s*,\s*import\.meta\.url\s*,?\s*\)/g;
const FILE =
  /new URL\(\s*(["'])([^"']+(?:\.(?:wasm|ttf|otf|woff2|css)|-worker\.mjs))\1\s*,\s*import\.meta\.url\s*,?\s*\)/g;
const PLACEHOLDER = /"__sw_file_([A-Za-z0-9_$-]+)__"/g;

/** The workers, WebAssembly modules, fonts and stylesheets that packages name by `import.meta.url`,
 * built or copied. */
export function urlsBeside(): Plugin {
  return {
    name: "urls-beside",
    async transform(code, id) {
      if (
        !code.includes("import.meta.url") ||
        !/new Worker\(|\.(wasm|[to]tf|woff2|css)\b|-worker\.mjs\b/.test(code)
      )
        return null;
      const dir = dirname(id.split("?")[0] as string);
      const place = (ref: string) => `new URL("__sw_file_${ref}__", import.meta.url)`;
      let changed = false;
      // what is not beside the module is a package's file
      const packaged = new Map<string, string>();
      for (const [, , name = ""] of code.matchAll(FILE))
        if (/^(@|[a-z])/.test(name) && !existsSync(resolve(dir, name))) {
          const found = await this.resolve(name, id);
          if (found && existsSync(found.id)) packaged.set(name, found.id);
        }
      const emitted = code
        .replace(WORKER, (all, _quote, name: string) => {
          const file = resolve(dir, name);
          if (!existsSync(file)) return all;
          changed = true;
          const ref = this.emitFile({
            type: "chunk",
            id: file,
            name: basename(file).replace(/\.m?js$/, ""),
          });
          return `new Worker(${place(ref)}`;
        })
        .replace(FILE, (all, _quote, name: string) => {
          const file = packaged.get(name) ?? resolve(dir, name);
          if (!existsSync(file)) return all;
          changed = true;
          const ref = this.emitFile({
            type: "asset",
            name: basename(file),
            originalFileName: file,
            source: readFileSync(file),
          });
          return place(ref);
        });
      return changed ? { code: emitted, map: null } : null;
    },
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk" || !chunk.code.includes("__sw_file_")) continue;
        const up = "../".repeat(chunk.fileName.split("/").length - 1) || "./";
        chunk.code = chunk.code.replace(PLACEHOLDER, (_all, ref: string) =>
          JSON.stringify(`${up}${this.getFileName(ref)}`),
        );
      }
    },
  };
}
