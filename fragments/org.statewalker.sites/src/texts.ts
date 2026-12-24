// The texts the runtime writes: the buttons, the notifications, the jobs' titles, and the pages'
// and the report's own words, in the workspace's language.

export const TEXTS = {
  "action.new": "Write a Site from This Folder…",
  "action.write": "Write the Site",
  "action.page": "Write This Page Again",
  "action.rewrite": "Rewrite with a Remark…",
  "action.stop": "Stop Writing",
  "new.title": "Write a site",
  "new.message":
    "The assistant writes its pages from the files you choose, and links each statement to its source.",
  "new.name": "Name",
  "new.default": "{folder} site",
  "new.sources": "Files to read (paths and masks, separated by commas; ! leaves files out)",
  "new.next": "Propose the contents",
  "ready.title": "Write its pages now?",
  "ready.message":
    "Pages: {pages}. Files to read: {files}. You can change the contents page first: its topics, what should go in each, and the files to read.",
  "ready.unread": "Files that cannot be read: {count} ({names}).",
  "ready.write": "Write the pages",
  "ready.edit": "Edit the contents first",
  "rewrite.title": "Rewrite “{page}”",
  "rewrite.message": "It is written again from the same sources, and verified.",
  "rewrite.remark": "What should be different?",
  "rewrite.do": "Rewrite",
  cancel: "Cancel",
  "job.write": "Write {site}",
  "job.page": "Write {page}",
  "job.auto": "Bring {site} up to date",
  // where a page stands, in the explorer
  "state.planned": "Planned",
  "state.planned.text": "This page is in the contents, and not written yet",
  "state.writing": "Writing",
  "state.writing.text": "The assistant writes this page now",
  "state.current": "Current",
  "state.current.text": "Each statement is verified. Files used: {files}",
  "state.outdated": "Out of date",
  "state.outdated.text": "Its files or its topics changed since it was written",
  "state.nothing": "Nothing found",
  "state.nothing.text": "The files say nothing about this page's topics",
  "state.edited": "Edited",
  "state.edited.text": "Someone changed this page: it is written again only when asked",
  "state.failed": "Failed",
  "state.failed.text": "It was not written: {error}",
  "state.left": "Not in the contents",
  "state.left.text": "This page is no longer in the contents; nobody writes it any more",
  "site.waiting": "{count} to write",
  "site.waiting.text": "Pages planned or out of date: {count}",
  "site.problems": "Check",
  "problem.no-page": "Line {line}: “{text}” is under no page; a page is a topic with a link",
  "problem.bad-file":
    "Line {line}: “{text}” does not link a Markdown file of the site's own folder",
  "problem.same-file": "Line {line}: “{text}” links the same file as another topic",
  // a page's own words
  "page.sources": "Sources",
  "page.nothing": "Nothing found in the sources.",
  "place.lines": "lines {from}–{to}",
  "place.page": "page {page}",
  "place.sheet": "{sheet}, rows {from}–{to}",
  "place.slide": "slide {slide}",
  // the report
  "report.title": "Verification of {site}",
  "report.summary":
    "Statements: {statements}, on pages: {pages}. Each one was checked against the exact words it links, by code (the words, the numbers, the totals) and by a second request to the model.",
  "report.limit":
    "A model does part of this check and can be wrong. The last section lists statements to check yourself.",
  "report.changes": "Rewritten or removed",
  "report.changes.none": "Every statement passed the first time.",
  "report.removed": "Removed",
  "report.rewritten": "Rewritten",
  "report.conflicts": "Statements that disagree",
  "report.conflicts.none": "No two statements were found to disagree.",
  "report.yours": "Paragraphs people wrote that the files do not support",
  "report.waiting": "Not up to date",
  "report.unread": "Files that could not be read",
  "report.sample": "Check these yourself",
  "report.sample.text":
    "Statements picked at random: {count}, each with the words it rests on. Do the words say it?",
  // the notifications
  "notice.written": "{site} is written and verified. Pages: {count}",
  "notice.current": "{site} is up to date",
  "notice.left":
    "{site}: pages written: {count}, left for the next change or for Write the Site: {left}",
  "notice.marked": "{site}: pages out of date: {count}",
  "notice.failed": "{site} was not finished: {error}",
  "notice.report": "Report",
} as const;
export type TextKey = keyof typeof TEXTS;
/** A text in the interface language, `{name}` filled from `vars`. */
export type Say = (key: TextKey, vars?: Record<string, unknown>) => string;
