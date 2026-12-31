// A stylesheet made with Tailwind, in the fragment's server part, by webrun-tailwind: its rules are
// those of the classes the page's files hold, its named colours and sizes the sheet's own `@theme`.
// It reads no file: what the sheet imports is given with it.

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { compileTailwind } from "@statewalker/webrun-tailwind";
import { ID, type StyleSource, type Transformed } from "./api.js";

export async function compileStyle({
  path,
  source,
  imports,
  classes,
}: StyleSource): Promise<Transformed> {
  try {
    const files = new MemFilesApi();
    for (const [at, text] of Object.entries(imports))
      await files.write(`/${at}`, [new TextEncoder().encode(text)]);
    const base = `/${path.split("/").slice(0, -1).join("/")}`;
    return { code: await compileTailwind({ css: source, files, base, candidates: classes }) };
  } catch (e) {
    const message = String((e as Error)?.message ?? e);
    return { problem: { builder: ID, path, severity: "error", message } };
  }
}
