// The files a unified diff names: what a caller may not see is left out by them. A part whose files
// can't be read out of its first lines is left out for everybody.

const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 };

/** A name as git writes it, at the start of `text`: in quotes, with its bytes escaped as C does, or,
 * with none, all of it. The rest is what follows the quotes. */
function nameAt(text: string): { name: string; rest: string } | undefined {
  if (!text.startsWith('"')) return { name: text, rest: "" };
  const quoted = /^"((?:[^"\\]|\\.)*)"/.exec(text);
  if (!quoted) return undefined;
  const bytes: number[] = [];
  for (const [, octal, letter, plain] of (quoted[1] ?? "").matchAll(
    /\\([0-7]{3})|\\(.)|([^\\]+)/gs,
  )) {
    if (octal) bytes.push(Number.parseInt(octal, 8));
    else if (letter) bytes.push(ESCAPES[letter] ?? letter.charCodeAt(0));
    else bytes.push(...new TextEncoder().encode(plain));
  }
  return {
    name: new TextDecoder().decode(new Uint8Array(bytes)),
    rest: text.slice(quoted[0].length),
  };
}

/** The two names of a `diff --git` line, without their `a/` and `b/`. */
function pairOf(line: string): string[] | undefined {
  let first: string | undefined;
  let second: string | undefined;
  if (line.startsWith('"')) {
    const at = nameAt(line);
    first = at?.name;
    second = at?.rest.startsWith(" ") ? nameAt(at.rest.slice(1))?.name : undefined;
  } else if (line.endsWith('"')) {
    const at = line.indexOf(' "');
    first = line.slice(0, at);
    second = nameAt(line.slice(at + 1))?.name;
  } else {
    // nothing says where a name with spaces ends: the two are one name (a renamed file has lines
    // of its own for its names)
    const half = (line.length - 1) / 2;
    first = line.slice(0, half);
    second = line.slice(half + 1);
    if (line[half] !== " " || first.slice(2) !== second.slice(2)) return undefined;
  }
  if (!first?.startsWith("a/") || !second?.startsWith("b/")) return undefined;
  return [first.slice(2), second.slice(2)];
}

/** The files a part of a diff tells of; none when they can't be read. */
function filesOf(part: string): string[] | undefined {
  const [line = "", ...more] = part.split("\n");
  const one = /^(?:diff --(?:cc|combined)|\* Unmerged path) (.+)$/.exec(line)?.[1];
  if (one) {
    const name = nameAt(one)?.name;
    return name ? [name] : undefined;
  }
  const two = /^diff --git (.+)$/.exec(line)?.[1];
  if (!two) return undefined;
  const moved: string[] = [];
  for (const its of more) {
    if (/^(@@|---|\+\+\+|Binary|GIT binary)/.test(its)) break;
    const name = /^(?:rename|copy) (?:from|to) (.+)$/.exec(its)?.[1];
    const read = name && nameAt(name)?.name;
    if (read) moved.push(read);
  }
  return moved.length === 2 ? moved : pairOf(two);
}

/** Unified diff text without the files the caller may not see. */
export const visibleDiff = (text: string, visible: (path: string) => boolean): string =>
  text
    // (after a line feed alone: a file's own text may hold other ends of lines, then such words)
    .split(/(?<![^\n])(?=(?:diff --(?:git|cc|combined)|\* Unmerged path) )/)
    .filter((part) => filesOf(part)?.every(visible))
    .join("");
