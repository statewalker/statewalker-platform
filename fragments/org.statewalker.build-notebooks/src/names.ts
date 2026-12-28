/** Whether a source is a Markdown file, and so a notebook. */
export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);
