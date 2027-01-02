---
description: "How a document marks what a search found in it, and what each kind of file marks."
---

# What a search found, marked in the document

A result of the search opens its file at its place, and the document marks the words there: the match that the result shows in orange, and the others of the same section, page, slide or rows in yellow. No command does this, and no fragment knows another one's editor: a result is a `DocumentPlace` (`@statewalker/core.sdk/client`), and the client half that draws a kind of file reads from it what it knows.

## The contract

`openFile(uri, { place })` opens a file at a place. Beside the page, slide, rows, time, lines or section, a place may have `found`:

| Field | What it holds |
| --- | --- |
| `pattern`, `flags` | A regular expression: what matches it is marked. |
| `near` | The text that the result showed around the match. It tells which one of several the reader meant. |

An editor or a viewer gets the place as before, from `context.places((place) => …)` or the `goTo` of `useDocument`. These rules hold for each:

- **The mark is never in the document.** The file, the undo history and what other people see stay as they are.
- **It is there until the reader moves on**: presses in the document, types in it, presses Escape, or goes to another place, by a link, a result, the Outline, a thumbnail or the page number. Scrolling leaves it.
- **Words that are there no more mark nothing.** The place is opened all the same: the section, else the lines where it was.

`@statewalker/core.sdk/client` has what an editor needs:

| Export | For |
| --- | --- |
| `FoundMarks` | A text drawn as elements: `show(found, within)` marks it with the browser's own highlights (`::highlight`), again when it is drawn anew, and brings the match in sight. The elements stay as they are. What is beside the text, such as the time of a phrase, has the attribute `data-aside` and is not read. |
| `foundIn`, `nearestFound` | The matches in a text, and which one the reader meant. |
| `foundInParts` | The same, in paragraphs or cells. |
| `untilMovedOn` | Hears that the reader moved on. |

`createCodeEditor` (`@statewalker/system.files/code-editor`) does it by itself with its `places` option. The colours are the page's `--sw-found` and `--sw-found-nearest`.

## What each kind of file marks

| File | Opened in | Marked | Not marked |
| --- | --- | --- | --- |
| Markdown | Rich text editor | The words in the section, or in the block of a line | |
| Markdown | Markdown editor | The words in the source and in the preview | In the preview, a pattern that matches Markdown's own signs |
| Text, code, data | Code editor | The words in the lines found | |
| PDF | PDF viewer | The words on the page | A scanned page without text: it is shown |
| Word, OpenDocument text | Document Viewer | The words in the section | Words found only in the footnotes or endnotes |
| Word | DOCX Editor | The words in the section | Words found only in the footnotes or endnotes |
| Excel, CSV | Spreadsheet Viewer | The cells that hold the words; the rows, when none does | Charts and pictures |
| PowerPoint | Presentation Viewer | The words on the slide | Words found only in a slide's notes; charts and pictures |
| PowerPoint | PPTX Editor | The words on the slide, where one look goes over the whole word | Words found only in a slide's notes; charts and pictures |
| Recording, video | Player | The words in the phrases of that place | |
| E-book | E-book reader | The words in the chapter | |

A result found by its meaning alone has its place opened, and the words of the query marked where they occur. A file of another kind opens as it does elsewhere.
