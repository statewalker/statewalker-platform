// The styles of a client half (core.sdk styles.ts, the recipe), made in the fragment's server part by
// Tailwind's compiler, which is plain JavaScript, with the texts of the platform this builder
// carries. The package's own stylesheet, and what it imports, are the project's files.

import { type BuiltModule, clientStyles, type LoadStylesheet } from "@statewalker/core.sdk/archive";
import { readText } from "@statewalker/fragment.build/builder";
import type { FilesApi } from "@statewalker/webrun-files";
import { compile } from "tailwindcss";
import type { BuiltHalf } from "./api.js";
import { failure } from "./bundling.js";
import platform from "./generated/platform.js";

export async function stylesOf(
  files: FilesApi,
  id: string,
  client: BuiltModule,
  own: string | undefined,
): Promise<BuiltHalf> {
  try {
    const module = await clientStyles(
      { compile, ...platform.styles },
      { id, client, own, load: stylesheetsOf(files) },
    );
    return { module, problems: [] };
  } catch (e) {
    return { problems: failure(e, own ?? "") };
  }
}

/** Reads a stylesheet of the project, or of a package in its `node_modules`. */
const stylesheetsOf =
  (files: FilesApi): LoadStylesheet =>
  async (name, base) => {
    const path = /^[./]/.test(name)
      ? new URL(name, `file://${base.endsWith("/") ? base : `${base}/`}`).pathname
      : await ofPackage(files, name);
    const content = await readText(files, path);
    if (content === undefined) throw new Error(`The stylesheet "${name}" is not in the project`);
    return { path, base: path.slice(0, path.lastIndexOf("/") + 1), content };
  };

/** Where the package's stylesheet `name` (`@example/x/styles.css`) is. */
async function ofPackage(files: FilesApi, name: string): Promise<string> {
  const [, pkg = name, entry = ""] = /^((?:@[^/]+\/)?[^/]+)(\/.*)?$/.exec(name) ?? [];
  const folder = `/node_modules/${pkg}`;
  const { exports, style } = JSON.parse((await readText(files, `${folder}/package.json`)) ?? "{}");
  const target = exports?.[`.${entry}`];
  const file =
    typeof target === "string" ? target : (target?.style ?? target?.default ?? (entry || style));
  return new URL(`.${String(file).replace(/^\.?\/?/, "/")}`, `file://${folder}/`).pathname;
}
