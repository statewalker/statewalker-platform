Write the section to `section.md`, in Markdown, from `notes` only:

- The first line is `# ` followed by the section's `title`, exactly.
- 300 to 700 words, under `##` headings. Follow the section's `prompt`. A tutorial is numbered
  steps; a command reference lists each command with its options and an example.
- Code blocks only for commands and code that `notes` quotes.
- Link to another section of the site (listed in `contents`) as `[Title](<id>.md)`, or to one of
  its headings as `[text](<id>.md#<anchor>)`, the anchor being the heading in lowercase with
  spaces as dashes and punctuation removed. Link to no other file and no source file.
- End with `## Sources`: one line per file of `sources` the section relies on, as
  ``- `path/relative/to/source` ``.

When `reason` is given, the review sent the section back: `previous` is the section as it was.
Rewrite it so that the reason no longer holds, and keep the rest.
