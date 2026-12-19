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
  },
  // tests/module-docs.test.ts reads the fragments' and applications' definitions from their sources
  resolve: { conditions: ["source", "import", "module", "default"] },
  ssr: {
    // the "module" condition picks @opentelemetry/api's ESM build, whose imports have no extension:
    // transformed by Vite, as the Claude API's SDK that imports it is (org.statewalker.model-proxy,
    // statewalker-platform#389), they resolve
    resolve: { conditions: ["source", "import", "module", "default"] },
    noExternal: ["@anthropic-ai/sdk", "@opentelemetry/api"],
  },
});
