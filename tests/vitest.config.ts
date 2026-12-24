import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.test.ts"],
    // one file at a time: no-react-in-packages.test.ts writes a probe package into packages/ and
    // fragments/ for a moment, and the tests that list the modules (modules-doc, module-docs,
    // architecture) must never see it (statewalker-platform#459's CI: modules-doc.test.ts found
    // "__no-react-probe__"). The suite takes about a second longer.
    fileParallelism: false,
    // their packages name TypeScript sources under "source", which Node refuses in node_modules
    server: { deps: { inline: [/@portabletext\//, "@sanity/diff-match-patch"] } },
  },
  // tests/module-docs.test.ts reads the fragments' and applications' definitions from their sources
  resolve: { conditions: ["source", "import", "module", "default"] },
  ssr: { resolve: { conditions: ["source", "import", "module", "default"] } },
});
