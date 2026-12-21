// Generates the two scratch variants of system.files' api.ts from one table, so both say the
// same 35 commands, 5 adapters and 1 view (H11 of 06-comparison.md). Not wired into the package.
import { readFileSync, writeFileSync } from "node:fs";

const A = 'expose: ["agent", "mcp"]';
const cmds = [
  // key, local id, title, access, exposed, input, output
  [
    "save",
    "save",
    "Save",
    null,
    false,
    "v.strictObject({ uri: Uri, text: v.string() })",
    "v.string()",
  ],
  [
    "read",
    "read",
    "Read file",
    "read",
    true,
    'v.strictObject({ uri: Uri, encoding: v.optional(v.picklist(["text", "base64"])) })',
    "v.object({ text: v.optional(v.string()), base64: v.optional(v.string()), mimeType: v.string(), size: v.number(), mtime: v.optional(v.number()) })",
  ],
  [
    "write",
    "write",
    "Write file",
    null,
    true,
    "v.strictObject({ uri: Uri, text: v.optional(v.string()), base64: v.optional(v.string()) })",
    "v.object({ uri: v.string(), size: v.number() })",
  ],
  [
    "stat",
    "stat",
    "Stat",
    "read",
    true,
    "UriOnly",
    "v.union([v.object({ ...Entry.entries, exists: v.literal(true) }), v.object({ uri: v.string(), exists: v.literal(false) })])",
  ],
  [
    "list",
    "list",
    "List",
    "read",
    true,
    "v.strictObject(At)",
    "v.object({ entries: v.array(Entry) })",
  ],
  [
    "mimeType",
    "mime-type",
    "MIME type",
    "read",
    true,
    "UriOnly",
    "v.object({ mimeType: v.string() })",
  ],
  [
    "open",
    "open",
    "Open",
    null,
    false,
    "v.strictObject({ ...At, editor: v.optional(v.string()), reveal: v.optional(v.boolean()) })",
    "Shown",
  ],
  [
    "openWith",
    "open-with",
    "Open with",
    null,
    false,
    "v.strictObject({ ...At, editor: v.optional(v.string()) })",
    "ShownOrCancel",
  ],
  [
    "openFile",
    "open-file",
    "Open file",
    null,
    false,
    "v.strictObject({ path: v.optional(v.string()) })",
    "ShownOrCancel",
  ],
  [
    "editorsFor",
    "editors-for",
    "Editors for",
    "read",
    false,
    "UriOnly",
    "v.object({ editors: v.array(v.object({ id: v.string(), name: v.string(), source: v.string(), default: v.boolean() })) })",
  ],
  ["viewsOf", "views-of", "Views of", "read", true, "UriOnly", "v.object({ views: Uris })"],
  [
    "configureDefaultEditor",
    "configure-default-editor",
    "Default editor",
    null,
    false,
    "v.strictObject({ ...At, editor: v.optional(v.string()) })",
    "v.union([v.object({ pattern: v.string(), editor: v.string() }), Cancelled])",
  ],
  [
    "upload",
    "upload",
    "Upload",
    null,
    false,
    "v.strictObject({ ...At, files: v.array(v.object({ name: v.string(), base64: v.string() })) })",
    "v.object({ uris: Uris })",
  ],
  [
    "download",
    "download",
    "Download",
    "read",
    false,
    "v.strictObject(At)",
    "v.object({ name: v.string(), base64: v.string() })",
  ],
  [
    "newFile",
    "new-file",
    "New file",
    null,
    true,
    'v.strictObject({ uri: v.optional(Folder), name: v.optional(v.pipe(v.string(), v.description("The file\'s name; asked in a dialog when absent"))) })',
    "UriOrCancel",
  ],
  [
    "newFolder",
    "new-folder",
    "New folder",
    null,
    true,
    'v.strictObject({ uri: v.optional(Folder), name: v.optional(v.pipe(v.string(), v.description("The folder\'s name; asked in a dialog when absent"))) })',
    "UriOrCancel",
  ],
  [
    "rename",
    "rename",
    "Rename",
    null,
    true,
    'v.strictObject({ ...At, name: v.optional(v.pipe(v.string(), v.description("The new name; asked in a dialog when absent"))) })',
    "UriOrCancel",
  ],
  [
    "move",
    "move",
    "Move",
    null,
    true,
    'v.strictObject({ from: Uri, to: v.pipe(v.string(), v.description("The target folder, or the new URI")) })',
    "UriResult",
  ],
  [
    "delete",
    "delete",
    "Delete",
    null,
    true,
    'v.strictObject({ ...At, uris: v.optional(Uris), confirm: v.optional(v.pipe(v.boolean(), v.description("false: no dialog (an agent with no page)"))) })',
    "v.union([v.object({ deleted: Uris }), Cancelled])",
  ],
  ["duplicate", "duplicate", "Duplicate", null, true, "v.strictObject(At)", "UriResult"],
  [
    "copy",
    "copy",
    "Copy",
    null,
    false,
    "v.strictObject({ ...At, uris: v.optional(Uris) })",
    "Clipboard",
  ],
  [
    "cut",
    "cut",
    "Cut",
    null,
    false,
    "v.strictObject({ ...At, uris: v.optional(Uris) })",
    "Clipboard",
  ],
  [
    "paste",
    "paste",
    "Paste",
    null,
    false,
    "v.strictObject({ ...At, onClash: v.optional(OnClash) })",
    "Done",
  ],
  ["copyTo", "copy-to", "Copy to", null, true, "Transfer", "Done"],
  ["moveTo", "move-to", "Move to", null, true, "Transfer", "Done"],
  ["copyPath", "copy-path", "Copy path", null, false, "v.strictObject(At)", "UriResult"],
  [
    "mount",
    "mount",
    "Mount",
    null,
    false,
    "v.strictObject({ name: v.string(), backend: v.string(), root: v.optional(v.string()), handle: v.optional(v.string()), title: v.optional(v.string()), mountPoint: v.optional(v.string()) })",
    "MountResult",
  ],
  [
    "editMount",
    "edit-mount",
    "Edit mount",
    null,
    false,
    "v.strictObject({ name: v.string(), title: v.optional(v.string()), mountPoint: v.optional(v.string()) })",
    "v.object({ name: v.string(), title: v.string(), mountPoint: v.string() })",
  ],
  [
    "unmount",
    "unmount",
    "Unmount",
    null,
    false,
    "v.strictObject({ name: v.optional(v.string()), uri: v.optional(v.string()), confirm: v.optional(v.boolean()) })",
    "MountResult",
  ],
  [
    "changes",
    "changes",
    "Changes",
    "read",
    true,
    "v.strictObject({ since: v.optional(v.number()) })",
    "v.object({ seq: v.number(), batches: v.array(ChangeBatch) })",
  ],
  [
    "watch",
    "watch",
    "Watch files",
    "read",
    false,
    "v.strictObject({ uri: Uri, open: v.optional(v.boolean()) })",
    'v.object({ watching: v.picklist(["watcher", "scan", "none"]) })',
  ],
  [
    "projects",
    "projects",
    "Projects",
    "read",
    true,
    'v.strictObject({ under: v.optional(v.pipe(v.string(), v.description("Only projects under this folder"))) })',
    "v.object({ projects: v.array(ProjectData) })",
  ],
  [
    "projectOf",
    "project-of",
    "Project of",
    "read",
    true,
    "UriOnly",
    "v.object({ project: v.optional(ProjectData) })",
  ],
  [
    "openAsProject",
    "open-as-project",
    "Open as project",
    null,
    true,
    "v.strictObject({ uri: v.optional(Folder), name: v.optional(v.string()), natures: v.optional(Uris) })",
    "v.union([v.object({ project: ProjectData }), Cancelled])",
  ],
  [
    "natures",
    "natures",
    "Natures",
    "read",
    true,
    "v.strictObject(At)",
    "v.object({ natures: v.array(v.object({ id: v.string(), title: v.string(), source: v.string() })), detected: v.optional(Uris) })",
  ],
];
const adapters = [
  ["projectFiles", "project", "ProjectFilesApi"],
  ["fileContent", "content", "FileContentApi"],
  ["fileSelection", "selection", "FileSelectionApi"],
  ["projectChanges", "changes", "ProjectChangesApi"],
  ["nature", "nature", "NatureSpec"],
];
const pascal = (k) => k[0].toUpperCase() + k.slice(1);
const ifaces = `import type { FileContent as FileContentApi, FileSelectionApi, NatureSpec, ProjectChangesApi, ProjectFiles as ProjectFilesApi } from "../src/api.js";\n`;
const schemas = readFileSync(new URL("./_schemas.part.txt", import.meta.url), "utf8");
const meta = (c) => [c[3] ? `access: "${c[3]}"` : null, c[4] ? A : null].filter(Boolean);

// variant 1: one token per command (today's ADR shape, tightened: Valibot + json())
let t = `// SCRATCH (H11): system.files' tokens as separate commandToken calls with Valibot schemas.\n// Generated by gen-variants.mjs; not part of the package.\nimport { adapterToken, commandToken, type Rendition, viewToken } from "@statewalker/core.kernel";\nimport { toStandardJsonSchema as json } from "@valibot/to-json-schema";\nimport * as v from "valibot";\n${ifaces}\nexport const ID = "system.files";\n\n${schemas}\n`;
for (const c of cmds) {
  t += `export const ${pascal(c[0])} = commandToken(\`\${ID}/${c[1]}\`, {\n  title: ${JSON.stringify(c[2])},\n${meta(
    c,
  )
    .map((m) => `  ${m},\n`)
    .join("")}  input: json(${c[5]}),\n  output: json(${c[6]}),\n});\n`;
}
for (const a of adapters)
  t += `export const ${pascal(a[0])} = adapterToken<${a[2]}>(\`\${ID}/${a[1]}\`);\n`;
t += `export const Text = viewToken<Rendition & { body: string }>("text");\n`;
writeFileSync(new URL("./tokens-api.ts", import.meta.url), t);

// variant 2: one nested contract object (02-contract-implement.md)
for (const [file, fn] of [
  ["contract-api.ts", "contract"],
  ["contract-alias-api.ts", "contractAliased"],
]) {
  let s = `// SCRATCH (H11): system.files' tokens as ONE nested contract object (02-contract-implement.md),\n// through \`${fn}\`. Generated by gen-variants.mjs; not part of the package.\nimport type { Rendition } from "@statewalker/core.kernel";\nimport { toStandardJsonSchema as json } from "@valibot/to-json-schema";\nimport * as v from "valibot";\n${ifaces}import { ${fn}, type, view } from "./contract.js";\n\n${schemas}\nexport const files = ${fn}("system.files", {\n  title: "Files",\n  commands: {\n`;
  for (const c of cmds) {
    const id = c[1] === c[0] ? "" : ` id: "${c[1]}",`;
    s += `    ${c[0]}: {${id}\n      title: ${JSON.stringify(c[2])},\n${meta(c)
      .map((m) => `      ${m},\n`)
      .join("")}      input: json(${c[5]}),\n      output: json(${c[6]}),\n    },\n`;
  }
  s += "  },\n  adapters: {\n";
  for (const a of adapters) s += `    ${a[0]}: type<${a[2]}>({ id: "${a[1]}" }),\n`;
  s += `  },\n  views: {\n    text: view<Rendition & { body: string }>({ id: "text", global: true }),\n  },\n});\n`;
  writeFileSync(new URL(`./${file}`, import.meta.url), s);
}
