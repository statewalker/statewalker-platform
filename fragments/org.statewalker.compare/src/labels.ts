// The comparison's texts, by key, in English; the sidecar `org.statewalker.compare.l10n` gives the
// other languages under the same keys.

export const LABELS = {
  "compare.now": "Now",
  "compare.loading": "Reading both versions…",
  "compare.previous": "Previous change",
  "compare.next": "Next change",
  "compare.count": "Changes: {count}",
  "compare.same": "Both versions are the same.",
  "compare.lineEnds": "Only the line endings differ.",
  "compare.encoding": "Both versions have the same text, in another encoding.",
  "compare.sameText":
    "Both versions have the same text. Formatting, images or other content may differ.",
  "compare.absent": "This version has no such file.",
  "compare.binary": "One of the versions has no text to compare.",
  "compare.too-large": "One of the versions is too large to compare.",
  "compare.unchanged": "$ unchanged lines",
} as const;

export type LabelKey = keyof typeof LABELS;
