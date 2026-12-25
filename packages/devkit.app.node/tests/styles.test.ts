// The page's build with a package whose module imports a stylesheet: it is left out, and the rest
// of the package is there.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import { stylesLeftOut } from "../src/styles.js";

test("a stylesheet that a module imports is left out of the build", async () => {
  const dir = mkdtempSync(join(tmpdir(), "styles-"));
  writeFileSync(join(dir, "inputs.css"), "@import url('https://example.org/x.css');\nb { top: 0 }");
  writeFileSync(
    join(dir, "app.js"),
    "import './inputs.css';\nexport const range = () => 'here';\n",
  );
  const build = await rolldown({ input: join(dir, "app.js"), plugins: [stylesLeftOut()] });
  const { output } = await build.generate({ format: "esm" });
  expect(output).toHaveLength(1);
  expect(output[0].code).toContain("here");
  expect(output[0].code).not.toContain("example.org");
});
