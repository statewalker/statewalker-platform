// A site that has its packages itself (statewalker/statewalker-root#1165): what a file of the CDN
// names, the site with every package its pages need and no other, a build with no network, a
// package that can't be fetched, and the search box. The CDN is a table here.

// @vitest-environment jsdom
import { buildOnce, readText, writeBytes } from "@statewalker/fragment.build/builder";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test, vi } from "vitest";
import { ID, NOTEBOOK_KIT } from "../src/api.js";
import { moduleOf } from "../src/modules.js";
import { packagePath } from "../src/names.js";
import { pipeline } from "../src/notebooks.js";
import { fetchPackage, moduleRefs, styleRefs } from "../src/packages.js";
import { pageOf } from "../src/page.js";
import { SEARCH_BOX, SEARCH_CODE, sectionsOf } from "../src/search.js";

const CDN = "https://cdn.example";
const KIT = `/${NOTEBOOK_KIT}`;
/** The CDN's files, by their addresses; `[address]`: it answers from another. */
const FILES: Record<string, string | [string]> = {
  [`${KIT}/runtime`]: `export * from "${KIT}/es2022/runtime.mjs";`,
  [`${KIT}/es2022/runtime.mjs`]: `import "/base@^1.0.0?target=es2022";const library={d3:()=>import("${CDN}/d3"),tex:()=>import("./dist/src/runtime/stdlib/tex.mjs"),_:()=>import("${CDN}/lodash")};export const define=()=>library;
//# sourceMappingURL=runtime.mjs.map`,
  [`${KIT}/es2022/dist/src/runtime/stdlib/tex.mjs`]: `import k from"${CDN}/katex";const l=document.createElement("link");l.href="${CDN}/katex/dist/katex.min.css";export const tex=k;`,
  [`${KIT}/dist/src/styles/index.css`]: '@import url("./global.css");',
  [`${KIT}/dist/src/styles/global.css`]: "p{color:red}",
  [`${KIT}/dist/src/runtime/stdlib/inputs.css`]: "form{margin:0}",
  [`${KIT}/dist/src/styles/theme-air.css`]: "",
  [`${KIT}/dist/src/styles/theme-near-midnight.css`]: "",
  "/base@^1.0.0?target=es2022": "export const base=1;",
  "/d3": 'export * from "/d3@7.9.2/es2022/d3.mjs";',
  "/d3@7.9.2/es2022/d3.mjs": "export const max=Math.max;",
  "/katex": "export default 1;",
  "/katex/dist/katex.min.css": ["/katex@1.2.3/dist/katex.min.css"],
  "/katex@1.2.3/dist/katex.min.css":
    "@font-face{src:url(fonts/a.woff2)format('woff2'),url(fonts/a.woff)format('woff')}",
  "/katex@1.2.3/dist/fonts/a.woff2": "font",
  "/lodash": "export default 2;",
};

function cdn(files = FILES) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    // as a server reads it: some hosts escape the "^" of an address (Node 24), some do not
    const path = decodeURIComponent(url.slice(CDN.length));
    asked.push(path);
    const found = files[path];
    const at = Array.isArray(found) ? (found[0] as string) : path;
    const body = files[at];
    if (body === undefined) return new Response("", { status: 404 });
    const type = /\.css$/.test(at)
      ? "text/css"
      : /woff2$/.test(at)
        ? "font/woff2"
        : "text/javascript";
    const res = new Response(body as string, { headers: { "content-type": type } });
    Object.defineProperty(res, "url", { value: CDN + at });
    return res;
  });
  return asked;
}

/** A project in memory, built. */
function site(sources: Record<string, string>, storage = new MemFilesApi()) {
  const files = new MemFilesApi();
  const state = new MemFilesApi();
  const build = async (changed: Record<string, string> = sources) => {
    for (const [path, text] of Object.entries(changed)) await writeBytes(files, path, text);
    const builders = pipeline(
      {
        project: { name: "p", uri: "resource://p" },
        config: { cdn: `${CDN}/`, runtime: `${CDN}${KIT}/runtime` },
        files,
        output: new CompositeFilesApi(files, "/build"),
        outputPath: "build",
        place: () => files,
      },
      {
        storage,
        page: async (path, text, urls, its) => pageOf(path, text, urls, its),
        module: moduleOf,
        fetched: fetchPackage,
      },
    );
    return buildOnce({
      storage: state,
      folder: "/s",
      files,
      outputPath: "build",
      builders,
      builder: ID,
    });
  };
  const read = (path: string) => readText(files, `build/${path}`);
  /** The paths of its packages, without the folder of their server. */
  const packages = async () => {
    const paths: string[] = [];
    for await (const { path, kind } of files.list("/build/_npm", { recursive: true }))
      if (kind === "file") paths.push(path.replace("/build/_npm/cdn.example/", ""));
    return paths.sort();
  };
  return { build, read, packages, storage };
}

// biome-ignore lint/suspicious/noTemplateCurlyInString: the notebook's own expression
const TEX = '# A\n\nIt is ${tex`x`}.\n\n```js\nimport { a } from "../lib/a.ts";\na\n```\n';
const SOURCES = {
  "notes/a.md": TEX,
  "lib/a.ts": 'import { max } from "npm:d3";\nexport const a: number = max(1, 2);\n',
};

test("what a module names: imports, files by a whole address or beside it, a folder", () => {
  const code = `import a from"/a@1";import("./b.mjs");import(x);f("${CDN}/c.wasm");new URL("d.wasm",import.meta.url);new URL("./e.wasm",import.meta.url);u=\`${CDN}/f/\${n}\`;g="https://other.example/h.css";say("${CDN}/i")`;
  const refs = moduleRefs(code, `${CDN}/p@1/m.mjs`, CDN);
  expect(refs.map(({ url, as }) => [url.slice(CDN.length), as])).toEqual([
    ["/a@1", "import"],
    ["/p@1/b.mjs", "dynamic"],
    ["/c.wasm", "address"],
    ["/p@1/d.wasm", "beside"],
    ["/p@1/e.wasm", "beside"],
    ["/f/", "folder"],
  ]);
  expect(refs.map(({ start, end }) => code.slice(start, end))).toEqual([
    "/a@1",
    "./b.mjs",
    `"${CDN}/c.wasm"`,
    "d.wasm",
    "./e.wasm",
    `${CDN}/f/`,
  ]);
  const css = "@import 'a.css';p{background:url(data:x)}q{src:url(\"b.woff2\"),url(b.ttf)}";
  expect(styleRefs(css, `${CDN}/s/m.css`, CDN).map(({ url }) => url)).toEqual([
    `${CDN}/s/a.css`,
    `${CDN}/s/b.woff2`,
  ]);
});

test("a whole address read beside a module is named once", () => {
  const code = `new URL("${CDN}/x.wasm", import.meta.url)`;
  expect(moduleRefs(code, `${CDN}/m.mjs`, CDN)).toEqual([
    { url: `${CDN}/x.wasm`, start: 9, end: 9 + `${CDN}/x.wasm`.length, as: "beside" },
  ]);
});

test("no two addresses have one path, and none is the folder of another", () => {
  const paths = [
    "/v@^6.1.8?target=es2022",
    "/v@~6.1.8?target=es2022",
    "/v@6.1.8?target=es2022",
    "/v@6.1.8_target_es2022",
    "/a",
    "/a.js",
    "/a?raw",
    "/a.js?raw",
    "/a?b=c/d",
    "/sql",
    "/sql.js",
    "/sql.js/dist/sql-wasm.wasm",
    "/a.css",
    "/a.css?b",
    "/100%",
  ].map((path) => packagePath(CDN + path));
  expect(new Set(paths).size).toBe(paths.length);
  for (const path of paths) {
    expect(path).toMatch(/^_npm\/cdn\.example\/[\w@.~/-]+\.(js|css|wasm)$/);
    expect(paths.filter((other) => other.startsWith(`${path}/`))).toEqual([]);
  }
  expect(packagePath(`${CDN}/v@%5E1`)).toBe(packagePath(`${CDN}/v@^1`));
});

test("two versions of a package, and one named as a file, are in one site", async () => {
  cdn({
    ...FILES,
    "/d3":
      'import "/v@^6?x";import "/v@~6?x";import "/sql.js";new URL("/sql.js/a.wasm",import.meta.url);',
    "/v@^6?x": "export const v=1;",
    "/v@~6?x": "export const v=2;",
    "/sql.js": "export default 1;",
    "/sql.js/a.wasm": "wasm",
  });
  const { build, read } = site(SOURCES);
  expect((await build()).problems).toEqual([]);
  const at = "_npm/cdn.example";
  expect(await read(`${at}/v@~5e6~3fx.js`)).toContain("v=1");
  expect(await read(`${at}/v@~7e6~3fx.js`)).toContain("v=2");
  expect(await read(`${at}/sql.js~/a.wasm`)).toBe("wasm");
});

test("a site has the packages its pages need, and no other: nothing names the CDN", async () => {
  cdn();
  const { build, read, packages } = site(SOURCES);
  expect((await build()).problems).toEqual([]);
  const kit = `${NOTEBOOK_KIT}`;
  expect(await packages()).toEqual(
    [
      `${kit}/dist/src/runtime/stdlib/inputs.css`,
      `${kit}/dist/src/styles/global.css`,
      `${kit}/dist/src/styles/index.css`,
      `${kit}/dist/src/styles/theme-air.css`,
      `${kit}/dist/src/styles/theme-near-midnight.css`,
      `${kit}/es2022/dist/src/runtime/stdlib/tex.mjs.js`,
      `${kit}/es2022/runtime.mjs.js`,
      `${kit}/runtime.js`,
      "base@~5e1.0.0~3ftarget~3des2022.js",
      "d3.js",
      "d3@7.9.2/es2022/d3.mjs.js",
      "katex.js",
      "katex/dist/katex.min.css",
      "katex@1.2.3/dist/fonts/a.woff2",
    ].sort(),
  );
  const at = "_npm/cdn.example";
  expect(await read("notes/a.html")).toContain(`href="../${at}/${kit}/dist/src/styles/index.css"`);
  expect(await read("notes/a.html.js")).toContain(`from "../${at}/${kit}/runtime.js"`);
  expect(await read("lib/a.js")).toContain(`"../${at}/d3.js"`);
  const runtime = await read(`${at}/${kit}/es2022/runtime.mjs.js`);
  expect(runtime).toContain('import "../../../base@~5e1.0.0~3ftarget~3des2022.js"');
  expect(runtime).toContain('import("./dist/src/runtime/stdlib/tex.mjs.js")');
  // what no cell reads stays an address that nothing asks for
  expect(runtime).toContain(`import("${CDN}/lodash")`);
  expect(runtime).not.toContain("sourceMappingURL");
  const tex = await read(`${at}/${kit}/es2022/dist/src/runtime/stdlib/tex.mjs.js`);
  expect(tex).toContain(
    'l.href=new URL("../../../../../../../katex/dist/katex.min.css",import.meta.url).href',
  );
  expect(await read(`${at}/katex/dist/katex.min.css`)).toContain(
    "url(../../katex@1.2.3/dist/fonts/a.woff2)",
  );
  for (const file of ["notes/a.html", "notes/a.html.js", "lib/a.js"])
    expect(await read(file), file).not.toContain(CDN);
});

test("a build with no network has what was fetched before; what is needed no more goes", async () => {
  cdn();
  const first = site(SOURCES);
  await first.build();
  const asked = cdn({});
  const again = site(SOURCES, first.storage);
  expect((await again.build()).problems).toEqual([]);
  expect(asked).toEqual([]);
  expect(await again.packages()).toEqual(await first.packages());
  await again.build({ "notes/a.md": "# A\n" });
  expect((await again.packages()).filter((path) => !path.endsWith(".css"))).toEqual([]);
});

test("a package that can't be fetched is read on the CDN, and the build says so", async () => {
  const { "/d3": _, ...others } = FILES;
  cdn(others);
  const { build, read } = site(SOURCES);
  expect((await build()).problems).toEqual([
    expect.objectContaining({ severity: "warning", message: expect.stringMatching(/d3: .*404/) }),
  ]);
  expect(await read("_npm/cdn.example/d3.js")).toContain(`export * from "${CDN}/d3"`);
});

test("only the CDN's own files are fetched", async () => {
  const asked = cdn({ "/a": ["/b"] });
  expect(await fetchPackage("https://other.example/a", CDN)).toHaveProperty("failure");
  expect(asked).toEqual([]);
});

test("the search box finds a section by the beginnings of its words", async () => {
  const sections = sectionsOf(
    '<p>Before.</p><h1 id="paris">Weather in Paris</h1><p>The <b>warm</b>est month.</p><h2 id="cafes">Cafés &amp; bars</h2><p>Open late.</p>',
  );
  expect(sections).toEqual([
    { text: "Before." },
    { id: "paris", title: "Weather in Paris", text: "The warmest month." },
    { id: "cafes", title: "Cafés & bars", text: "Open late." },
  ]);
  vi.stubGlobal("fetch", async () =>
    Response.json([
      ["notes/a.html", "Weather", sections],
      ["notes/C#.html", "Sharp", [{ text: "Generics." }]],
    ]),
  );
  document.body.innerHTML = SEARCH_BOX;
  const base = "https://site.example/_search.js";
  new Function(SEARCH_CODE.replaceAll("import.meta.url", JSON.stringify(base)))();
  const found = async (words: string) => {
    const input = document.querySelector("input") as HTMLInputElement;
    input.value = words;
    input.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 20));
    return [...document.querySelectorAll<HTMLAnchorElement>(".search a")].map(({ href }) => href);
  };
  expect(await found("cafe op")).toEqual(["https://site.example/notes/a.html#cafes"]);
  expect((await found("warm"))[0]).toBe("https://site.example/notes/a.html#paris");
  expect(await found("generics")).toEqual(["https://site.example/notes/C%23.html"]);
  expect(await found("arm")).toEqual([]);
  expect(await found("")).toEqual([]);
});
