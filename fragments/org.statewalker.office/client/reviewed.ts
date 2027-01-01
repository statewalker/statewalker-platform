// Whether a Word document holds what DOCX Editor's free packages don't show: tracked changes and
// comments.

import { strFromU8, unzipSync } from "fflate";

const CHANGE = /<w:(?:ins|del|moveFrom|moveTo|cellIns|cellDel|cellMerge|\w+Change)\s[^>]*w:author=/;
const PART = /^word\/(document|comments|footnotes|endnotes|header\d*|footer\d*)\.xml$/;

export function reviewed(bytes: Uint8Array): boolean {
  try {
    const parts = unzipSync(bytes, { filter: ({ name }) => PART.test(name) });
    return Object.entries(parts).some(([name, part]) => {
      const text = strFromU8(part);
      return name === "word/comments.xml" ? /<w:comment\s/.test(text) : CHANGE.test(text);
    });
  } catch {
    // no file of Word's: the engine says what is wrong with it
    return false;
  }
}
