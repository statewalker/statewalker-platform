// How an agent finds something in the files, from what costs little to what costs much: the way that the
// questions of apps/chat/tests/questions measure best (statewalker/statewalker-root#1188).

import { GetBlock, Search, SearchPattern } from "./api.js";

// system.files' command, by its id: this module goes into the bundle of a fragment that uses the guide,
// which has no need of system.files otherwise
const READ_DOCUMENT = "system.files/read-document";

/** The commands of the guide: worth being an agent's tools from its first request, where it otherwise
 * looks for its commands. */
export const GUIDE_TOOLS: readonly string[] = [
  Search.id,
  SearchPattern.id,
  GetBlock.id,
  READ_DOCUMENT,
];

export const GUIDE = `To find something in the user's files (documents, tables, code), go from what costs little to what costs much, and stop as soon as you can answer:
1. ${Search.id} with the main words, \`limit\` 20 and \`size\` 12000. It gives the best places with their text around what was found, which is often enough.
2. If they do not answer, search again with other words, at most twice: words the files would use, a synonym, a name you have just read, and the language of the files, which may not be the user's.
3. For an exact name, a number or a word of code, ${SearchPattern.id}.
4. For the whole text of one section, ${GetBlock.id} with its \`uri\` and \`key\`. Read a whole document with ${READ_DOCUMENT} only when it is short, or when the question is about all of it.
Do not read files one after the other to look for something. Name where you found each thing with a Markdown link to that place: the result's \`uri\`, \`#\` and its \`key\`, between < and >, as in [Offers](<resource://notes/my offers.pdf#page-3>). If you found nothing, say so.`;
