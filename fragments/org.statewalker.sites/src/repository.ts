// A repository of code among the files of a site (statewalker/statewalker-root#1199): its parts,
// what each is said to be for, what it declares and which others it imports. It is read from the
// folders, the manifests, the READMEs and the first lines of the code, with no model, and is what
// the model proposes the contents from; the diagrams of modules are drawn from it alone.

import type { DocumentPiece } from "@statewalker/fragment.build/api";
import { isCode } from "@statewalker/system.files/content";

/** A part of a repository: a package, or a folder of code. */
export interface Part {
  /** Its folder ("": the whole repository). */
  path: string;
  /** What its manifest calls it, or its folder's name. */
  name: string;
  description: string;
  /** The first words of its README, and the headings of it. */
  readme: string;
  headings: string[];
  /** Its files of code. */
  files: number;
  /** What it declares for the others, its entry's first. */
  declares: string[];
  /** The folders of the parts it imports, the most imported first. */
  uses: string[];
}

export interface Repository {
  /** The folder that holds it, in the project ("": the project itself). */
  root: string;
  parts: Part[];
  /** Its texts that belong to no code: guides, decisions. */
  documents: { path: string; headings: string[] }[];
}

/** The pages somebody asked for, and what they said of the repository. */
export interface Steering {
  notes: string[];
  pages: { title: string; description: string; under?: string }[];
}

/** One piece of a file, as the site's passages hold it. */
export interface Read {
  path: string;
  piece: Pick<DocumentPiece, "title" | "text" | "section" | "part">;
}

const MANIFEST =
  /^(?:package\.json|pyproject\.toml|setup\.py|cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|composer\.json|[^/]+\.(?:csproj|gemspec))$/i;
const README = /^readme(?:\.\w+)?$/i;
const ENTRY = /^(?:index|main|mod|lib|api|__init__)\.\w+$/i;
const SCRIPT = /^(?:[cm]?[jt]sx?|vue|svelte)$/;
const TESTS =
  /(?:^|\/)(?:tests?|__tests__|spec|fixtures|examples?)\/|[._](?:test|spec|config)\.\w+$/i;
const MARKDOWN = /\.(?:md|mdx|markdown|rst|adoc)$/i;

/** The least files of code of a repository: without a manifest, and with one among many documents. */
const LEAST = 5;
const MANY = 20;
/** With fewer parts than this, folders are parts too. */
const FEW = 4;
const NAMES = 40;
/** The most names of one import. */
const STEPS = 12;

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const extensionOf = (path: string) => /\.(\w+)$/.exec(nameOf(path))?.[1]?.toLowerCase() ?? "";
const isWithin = (path: string, folder: string) => !folder || path.startsWith(`${folder}/`);
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** The folder that holds all of `paths`. */
function common(paths: readonly string[]): string {
  let shared = paths.length ? folderOf(paths[0] as string).split("/") : [];
  for (const path of paths) {
    const own = folderOf(path).split("/");
    let n = 0;
    while (n < shared.length && shared[n] === own[n]) n++;
    shared = shared.slice(0, n);
  }
  return shared.join("/");
}

/** An XML text without its elements of one name. */
function without(text: string, name: string): string {
  const [first = "", ...rest] = text.split(`<${name}>`);
  const end = `</${name}>`;
  return [
    first,
    ...rest.map((part) => (part.includes(end) ? part.slice(part.indexOf(end) + end.length) : "")),
  ].join("");
}

/** What a manifest calls its package, and says of it. */
export function manifestOf(path: string, text: string): { name?: string; description?: string } {
  if (/\.json$/i.test(path)) {
    try {
      const { name, description } = JSON.parse(text) as Record<string, unknown>;
      return {
        ...(typeof name === "string" && name && { name }),
        ...(typeof description === "string" && { description }),
      };
    } catch {
      return {};
    }
  }
  if (/\.mod$/i.test(path)) {
    const name = /^module\s+(\S+)/m.exec(text)?.[1];
    return name ? { name } : {};
  }
  if (/\.toml$/i.test(path)) {
    // the first of each belongs to the package: its dependencies come after
    const value = (key: string) =>
      new RegExp(`^${key}[ \\t]*=[ \\t]*["']([^"'\\n]*)["']`, "m").exec(text)?.[1];
    const [name, description] = [value("name"), value("description")];
    return { ...(name && { name }), ...(description && { description }) };
  }
  if (/pom\.xml$/i.test(path)) {
    const own = ["parent", "dependencies", "build"].reduce(without, text);
    const name = /<artifactId>([^<]+)</.exec(own)?.[1];
    const description = /<description>([^<]+)</.exec(own)?.[1];
    return { ...(name && { name }), ...(description && { description }) };
  }
  return {};
}

/** What a line of code imports, as it writes it; "" for a line that imports nothing. */
function importedBy(line: string, extension: string): string {
  const quoted =
    /^\s*(?:import|export|from|const|let|var|\}|require|use|#include|part|"|')[^"'\n]*["']([^"'\n]+)["']/.exec(
      line,
    )?.[1];
  if (SCRIPT.test(extension))
    return quoted && /^\s*(?:import\b|require\b)|\bfrom\s*["']|\brequire\(/.test(line)
      ? quoted
      : "";
  if (/^pyi?$/.test(extension)) return /^\s*(?:from|import)\s+([\w.]+)/.exec(line)?.[1] ?? "";
  if (extension === "go")
    return /^\s*(?:import\s+)?(?:[\w.]+\s+)?"([^"\s]+)"\s*$/.exec(line)?.[1] ?? "";
  if (extension === "rs") return /^\s*(?:pub\s+)?use\s+([\w:]+)/.exec(line)?.[1] ?? "";
  if (/^(?:java|kts?|scala|cs|swift|dart|php)$/.test(extension))
    return (
      /^\s*(?:import|using|use)\s+(?:static\s+)?([\w.\\]+)/.exec(line)?.[1] ??
      (/^\s*(?:import|require)/.test(line) ? (quoted ?? "") : "")
    );
  return quoted ?? "";
}

/** The part a file is in: the closest folder of one. */
export function partOf(parts: readonly Part[], path: string): Part | undefined {
  let best: Part | undefined;
  for (const part of parts)
    if (isWithin(path, part.path) && (!best || part.path.length > best.path.length)) best = part;
  return best;
}

/** Finds the part each import leads to. */
function finderOf(files: readonly string[], parts: readonly Part[], root: string) {
  const partAt = (path: string) => partOf(parts, path);
  const named = new Map(
    parts.flatMap((p) => [[p.name, p] as const, [p.name.replaceAll("-", "_"), p]]),
  );
  /** Each file and folder of code by the ends of its path, of two names at least, without its
   * extension: `import a.b.C` names no folder above them. One that several share leads nowhere. */
  const ends = new Map<string, Part | undefined>();
  const seen = new Set<string>();
  for (const file of files) {
    const own = file.slice(root ? root.length + 1 : 0).replace(/\.\w+$/, "");
    const part = partAt(file);
    for (let at = own; at && !seen.has(at); at = folderOf(at)) {
      seen.add(at);
      const names = at.split("/");
      for (let i = 0; i < names.length; i++) {
        if (i && names.length - i < 2) break;
        const end = names.slice(i).join("/");
        ends.set(end, ends.has(end) && ends.get(end) !== part ? undefined : part);
      }
    }
  }
  return {
    find(from: string, written: string): Part | undefined {
      if (written.startsWith(".") && /[/\\]|^\.+$/.test(written)) {
        const at = folderOf(from).split("/").filter(Boolean);
        for (const step of written.split("/"))
          if (step === "..") at.pop();
          else if (step && step !== ".") at.push(step);
        return partAt(at.join("/"));
      }
      const names = written.split(/::|[./\\]/, STEPS).filter(Boolean);
      // a script names a package and what is in it; other languages, folders of the package too,
      // after the names of who publishes it and before the name of what is in the file
      if (!SCRIPT.test(extensionOf(from)))
        for (let start = 0; start < names.length; start++)
          for (let to = names.length; to > start; to--) {
            const part = ends.get(names.slice(start, to).join("/"));
            if (part && (to - start > 1 || !start || to === names.length)) return part;
          }
      for (let name = written; name; name = folderOf(name)) {
        const part = named.get(name);
        if (part) return part;
      }
      return SCRIPT.test(extensionOf(from)) ? undefined : named.get(names[0] ?? "");
    },
  };
}

/** The first words of a README: what follows its title and its badges. */
function introOf(text: string): string {
  for (const paragraph of text.slice(0, 20_000).split(/\n[ \t\r]*\n/)) {
    const plain = oneLine(
      paragraph
        .slice(0, 2000)
        .replace(/^\s*#{1,6}\s.*$/gm, "")
        .replace(/<[^>\n]*>/g, "")
        .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, "")
        .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1"),
    );
    if (/\p{L}+\s+\p{L}+/u.test(plain) && !plain.startsWith("```")) return plain.slice(0, 400);
  }
  return "";
}

/** The folders of code, when manifests tell few parts apart: those right below what they share. */
function foldersOf(code: readonly string[], known: readonly string[]): string[] {
  return known.flatMap((folder) => {
    const own = code.filter(
      (f) =>
        isWithin(f, folder) &&
        !known.some((k) => k.length > folder.length && isWithin(f, k)) &&
        !TESTS.test(f),
    );
    const shared = common(own);
    const below = new Map<string, number>();
    for (const file of own) {
      const rest = file.slice(shared ? shared.length + 1 : 0).split("/");
      if (rest.length > 1) {
        const at = shared ? `${shared}/${rest[0]}` : (rest[0] as string);
        below.set(at, (below.get(at) ?? 0) + 1);
      }
    }
    return below.size > 1 ? [...below.keys()] : [];
  });
}

/** The repository that `passages` are of; undefined: they are no code. `read`: the whole text of
 * one of its files. */
export async function repositoryOf(
  passages: readonly Read[],
  read: (path: string) => Promise<string | undefined>,
): Promise<Repository | undefined> {
  const byFile = new Map<string, Read["piece"][]>();
  for (const { path, piece } of passages) {
    const own = byFile.get(path);
    if (own) own.push(piece);
    else byFile.set(path, [piece]);
  }
  const files = [...byFile.keys()];
  const code = files.filter((f) => isCode(extensionOf(f)));
  const manifests = files.filter((f) => MANIFEST.test(nameOf(f)));
  const enough = manifests.length ? 1 : LEAST;
  const mostly = code.length >= enough && code.length * 3 >= files.length;
  const partly = manifests.length && code.length >= MANY && code.length * 10 >= files.length;
  if (!mostly && !partly) return undefined;
  const root = common(files);

  const said = new Map<string, { name?: string; description?: string }>();
  for (const path of manifests)
    said.set(folderOf(path), {
      ...manifestOf(path, (await read(path)) ?? ""),
      ...said.get(folderOf(path)),
    });
  // a manifest's folder is a part when code is in it
  const folders = new Set([root, ...said.keys()]);
  if (folders.size < FEW + 1)
    for (const folder of foldersOf(code, [...folders])) folders.add(folder);
  const parts = [...folders].map((path): Part => {
    const { name, description } = said.get(path) ?? {};
    return {
      path,
      name: name ?? (nameOf(path) || "/"),
      description: oneLine(description ?? "").slice(0, 400),
      readme: "",
      headings: [],
      files: 0,
      declares: [],
      uses: [],
    };
  });

  const { find } = finderOf(code, parts, root);
  const uses = new Map<Part, Map<Part, number>>();
  // an entry says what a part is for others, and a test nothing
  const sorted = code
    .filter((f) => !TESTS.test(f))
    .map((path) => ({ path, entry: ENTRY.test(nameOf(path)) }))
    .sort((a, b) => Number(b.entry) - Number(a.entry));
  for (const path of code) {
    const part = partOf(parts, path);
    if (part) part.files++;
  }
  for (const { path } of sorted) {
    const part = partOf(parts, path);
    if (!part) continue;
    const extension = extensionOf(path);
    const script = SCRIPT.test(extension);
    const own = uses.get(part) ?? new Map<Part, number>();
    uses.set(part, own);
    for (const { title, text, part: number, section } of byFile.get(path) ?? []) {
      const lines = text.split("\n");
      for (const line of lines) {
        const written = importedBy(line, extension);
        const other = written && find(path, written);
        if (other && other !== part) own.set(other, (own.get(other) ?? 0) + 1);
      }
      const symbol =
        !number && title && title === section.replace(/-\d+$/, "") && title !== "default";
      if (!symbol || part.declares.length >= NAMES || part.declares.includes(title)) continue;
      if (script ? lines.some((l) => /^export\b/.test(l)) : !title.startsWith("_"))
        part.declares.push(title);
    }
  }
  for (const [part, own] of uses)
    part.uses = [...own].sort((a, b) => b[1] - a[1]).map(([other]) => other.path);

  const documents: Repository["documents"] = [];
  for (const path of files) {
    if (!MARKDOWN.test(path) && !README.test(nameOf(path))) continue;
    const headings = [
      ...new Set(
        (byFile.get(path) ?? []).map((p) => p.title).filter((t) => t && t !== nameOf(path)),
      ),
    ].map((h) => h.slice(0, 120));
    const part = parts.find((p) => p.path === folderOf(path));
    if (part && README.test(nameOf(path)) && !part.readme) {
      part.readme = introOf((await read(path)) ?? "");
      part.headings = headings;
    } else documents.push({ path, headings });
  }
  return { root, parts: parts.filter((p) => p.files || p.readme), documents };
}

/** The first of `texts`, as many as stay under `most` letters together. */
function firstOf(texts: readonly string[], most: number): string[] {
  let letters = 0;
  const end = texts.findIndex((text) => {
    letters += text.length;
    return letters > most;
  });
  return end < 0 ? [...texts] : texts.slice(0, end);
}

/** The letters of a repository told to the model. */
const TOLD = 60_000;

/** A repository, told in lines: its parts first, then its documents. */
export function told({ parts, documents }: Repository): string[] {
  const names = new Map(parts.map((p) => [p.path, p.name]));
  const shown = Math.max(4, Math.min(NAMES, Math.floor(800 / Math.max(1, parts.length))));
  const lines = [
    ...parts.map((p) => {
      const line = (label: string, text: string) => (text ? [`${label}: ${text}`] : []);
      return [
        `<file path=${JSON.stringify(p.path || "/")}>`,
        ...line("name", p.name),
        ...line("files of code", String(p.files)),
        ...line("described as", p.description),
        ...line("README", p.readme === p.description ? "" : p.readme),
        ...line("README's headings", p.headings.slice(0, 12).join(" | ")),
        ...line("declares", p.declares.slice(0, shown).join(", ")),
        ...line(
          "imports",
          p.uses
            .slice(0, 12)
            .map((u) => names.get(u) ?? u)
            .join(", "),
        ),
        "</file>",
      ].join("\n");
    }),
    ...documents.map((d) =>
      [`<file path=${JSON.stringify(d.path)}>`, ...d.headings.slice(0, 8), "</file>"].join("\n"),
    ),
  ];
  return firstOf(lines, TOLD);
}

/** The most pages a file may ask for, and letters of what it says. */
const PAGES = 30;
const NOTES = 10_000;

/** What `.devin/wiki.json` asks for; undefined: it says nothing that can be read. */
export function steeringOf(text: string): Steering | undefined {
  let given: unknown;
  try {
    given = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return undefined;
  }
  const field = (row: unknown, name: string): unknown =>
    row && typeof row === "object" ? (row as Record<string, unknown>)[name] : undefined;
  const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const rows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const notesOf = (value: unknown) =>
    rows(value)
      .map((n) => words(field(n, "content")) || words(n))
      .filter(Boolean);
  const notes = firstOf(notesOf(field(given, "repo_notes")), NOTES);
  const pages: Steering["pages"] = [];
  for (const row of rows(field(given, "pages"))) {
    const title = oneLine(words(field(row, "title"))).slice(0, 200);
    if (!title || pages.length >= PAGES || pages.some((p) => p.title === title)) continue;
    const purpose = [words(field(row, "purpose")), ...notesOf(field(row, "page_notes"))];
    const under = oneLine(words(field(row, "parent"))).slice(0, 200);
    pages.push({
      title,
      description: oneLine(purpose.filter(Boolean).join(" ")).slice(0, 1000),
      ...(under && under !== title && { under }),
    });
  }
  return notes.length || pages.length ? { notes, pages } : undefined;
}
