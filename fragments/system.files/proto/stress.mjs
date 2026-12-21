// H11 stress: replicates the 35 commands of a generated variant N times (keys suffixed) to find
// where declaration emit hits TS7056. Usage: node stress.mjs <variant.ts> <N> > out file.
import { readFileSync } from "node:fs";

const [file, n] = process.argv.slice(2);
const src = readFileSync(file, "utf8");
if (file.includes("tokens")) {
  const head = src.slice(0, src.indexOf("export const Save"));
  const body = src.slice(
    src.indexOf("export const Save"),
    src.indexOf("export const ProjectFiles"),
  );
  const tail = src.slice(src.indexOf("export const ProjectFiles"));
  let out = head;
  for (let i = 0; i < n; i++)
    out += body.replace(
      /export const (\w+) = commandToken\(`\$\{ID\}\/([\w-]+)`/g,
      `export const $1${i} = commandToken(\`\${ID}/$2-${i}\``,
    );
  process.stdout.write(out + tail);
} else {
  const a = src.indexOf("  commands: {\n") + "  commands: {\n".length;
  const b = src.indexOf("  },\n  adapters:");
  const body = src.slice(a, b);
  let mid = "";
  for (let i = 0; i < n; i++)
    mid += body.replace(
      /^ {4}(\w+): \{( id: "([\w-]+)",)?/gm,
      (_, k, _2, id) => `    ${k}${i}: { id: "${id ?? k}-${i}",`,
    );
  process.stdout.write(src.slice(0, a) + mid + src.slice(b));
}
