// The page's SHARED MODULES (statewalker/statewalker-platform#724): what the client half of an
// installed archive imports from the page it runs in, one instance for all: React, the platform's
// own modules and its component library. Everything else is bundled in the archive.
//
// `buildWeb` adds them to the page's own build when the application allows installed client halves
// (`AppBuild.installedClients`), so they share its chunks: `shared/<n>.js`, one per specifier, and
// `shared.json`, which names each one's file. The page links an installed client half's imports to
// them (core.shell.browser's connection/client-half.ts).

import { createRequire } from "node:module";
import type { Plugin } from "rolldown";

/** The specifiers a page shares with the installed client halves. */
export const PAGE_SPECIFIERS = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "@statewalker/core.sdk",
  "@statewalker/core.sdk/a2ui",
  "@statewalker/core.sdk/access",
  "@statewalker/core.sdk/access/sign-in",
  "@statewalker/core.sdk/client",
  "@statewalker/core.sdk/schema",
  "@statewalker/core.sdk/views",
  "@statewalker/core.shell.browser",
  "@statewalker/core.shell.browser/connection",
  "@statewalker/core.ui.view-shadcn",
  "@statewalker/webrun-views",
  "@statewalker/webrun-views-react",
] as const;

/** React's packages are CommonJS: a module that re-exports one names its exports itself. */
const COMMONJS = /^react(-dom)?(\/|$)/;
const NAME = /^[A-Za-z_$][\w$]*$/;
const PREFIX = "sw-shared:";

/** Whether an archive's client half leaves the import `id` to the page: a shared module, or
 * another core package, which a page that lacks it reports by name. */
export const isPageSpecifier = (id: string): boolean =>
  (PAGE_SPECIFIERS as readonly string[]).includes(id) || /^@statewalker\/core\./.test(id);

/** The page build's inputs for the shared modules, by their names in the build. */
export const sharedInputs = (): Record<string, string> =>
  Object.fromEntries(PAGE_SPECIFIERS.map((s, i) => [`shared/${i}`, `${PREFIX}${s}`]));

/** `shared.json`: each shared module's file, relative to the build. */
export const sharedFiles = (): Record<string, string> =>
  Object.fromEntries(PAGE_SPECIFIERS.map((s, i) => [s, `shared/${i}.js`]));

/** The modules of `sharedInputs`: each re-exports its specifier, as the page itself resolves it:
 * from the page's shell, whose React is the page's, else from the application at `root`. */
export function sharedModulesOfPage(root: string): Plugin {
  const shell = createRequire(`${root}package.json`).resolve("@statewalker/core.shell.browser");
  const places = [shell, `${root}web/main.tsx`];
  return {
    name: "shared-modules-of-page",
    async resolveId(source, importer) {
      if (source.startsWith(PREFIX)) return `\0${source}`;
      if (!importer?.startsWith(`\0${PREFIX}`)) return null;
      for (const place of places) {
        const found = await this.resolve(source, place, { skipSelf: true });
        if (found) return found;
      }
      throw new Error(`The page's shared module "${source}" is not installed`);
    },
    load(id) {
      if (!id.startsWith(`\0${PREFIX}`)) return null;
      const specifier = id.slice(PREFIX.length + 1);
      const from = JSON.stringify(specifier);
      if (!COMMONJS.test(specifier)) return `export * from ${from};`;
      const names = Object.keys(createRequire(shell)(specifier)).filter(
        (n) => NAME.test(n) && n !== "default",
      );
      return `import all from ${from};\nexport default all;\nexport const { ${names.join(", ")} } = all;`;
    },
  };
}
