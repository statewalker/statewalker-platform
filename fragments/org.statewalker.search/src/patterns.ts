// The regular expressions a caller may search the commands with. Whoever may call the search chooses
// the pattern, and the runtime waits while it runs: only those that can't take long are taken. With
// no group, and at most one repetition, each place of a short text is tried a few times at most.

/** The longest pattern taken. */
const MAX_PATTERN = 200;

/** Why `pattern` is not taken, in English; undefined when it is. */
export function refusedPattern(pattern: string): string | undefined {
  if (pattern.length > MAX_PATTERN) return `it is longer than ${MAX_PATTERN} characters`;
  if (/\\[pPk]/.test(pattern)) return "\\p and \\k are not taken";
  try {
    new RegExp(pattern);
  } catch {
    return "it is not a regular expression";
  }
  // without what is escaped and the classes, which each stand for one character
  const bare = pattern.replace(/\\./g, "x").replace(/\[[^\]]*\]/g, "x");
  if (/[()]/.test(bare)) return "it has a group: write the choices apart, as in move|copy";
  if ((bare.match(/[*+{]/g) ?? []).length > 1 || (bare.match(/\?/g) ?? []).length > 3)
    return "it repeats too much: one of * + {} at most";
  return undefined;
}
