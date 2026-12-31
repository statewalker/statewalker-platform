// COPIED from statewalker-platform apps/files fragments/org.statewalker.portable-text/client/schema.ts.
// The editor's schema: the types @portabletext/markdown produces from Markdown with its default
// schema (headings, quotes, lists, marks, links, code blocks, images, rules, HTML, tables,
// callouts), so every block a Markdown file gives can be shown and saved back, and `source`, the
// Markdown none of them holds (./document.ts).
import type { SchemaDefinition } from "@portabletext/editor";

const imageFields = [
  { name: "src", type: "string" },
  { name: "alt", type: "string" },
  { name: "title", type: "string" },
] as const;

export const schemaDefinition = {
  block: { fields: [{ name: "checked", type: "boolean" }] },
  styles: [
    { name: "normal", title: "Paragraph" },
    { name: "h1", title: "Heading 1" },
    { name: "h2", title: "Heading 2" },
    { name: "h3", title: "Heading 3" },
    { name: "h4", title: "Heading 4" },
    { name: "h5", title: "Heading 5" },
    { name: "h6", title: "Heading 6" },
    { name: "blockquote", title: "Quote" },
  ],
  lists: [
    { name: "bullet", title: "Bulleted list" },
    { name: "number", title: "Numbered list" },
    { name: "task", title: "Task list" },
  ],
  decorators: [
    { name: "strong", title: "Bold" },
    { name: "em", title: "Italic" },
    { name: "code", title: "Code" },
    { name: "strike-through", title: "Strikethrough" },
    { name: "underline", title: "Underline" },
  ],
  annotations: [
    {
      name: "link",
      title: "Link",
      fields: [
        { name: "href", type: "string" },
        { name: "title", type: "string" },
      ],
    },
  ],
  blockObjects: [
    {
      name: "callout",
      title: "Callout",
      fields: [
        { name: "tone", type: "string" },
        {
          name: "content",
          type: "array",
          // what stands in it as in the document (./document.ts IN_CALLOUT)
          of: [
            { type: "block" },
            {
              type: "object",
              name: "code",
              fields: [
                { name: "language", type: "string" },
                { name: "code", type: "string" },
              ],
            },
          ],
        },
      ],
    },
    {
      name: "code",
      title: "Code block",
      fields: [
        { name: "language", type: "string" },
        { name: "code", type: "string" },
      ],
    },
    { name: "horizontal-rule", title: "Horizontal rule" },
    { name: "html", title: "HTML", fields: [{ name: "html", type: "string" }] },
    { name: "image", title: "Image", fields: imageFields },
    {
      name: "source",
      title: "Markdown",
      fields: [
        { name: "markdown", type: "string" },
        { name: "properties", type: "boolean" },
      ],
    },
    {
      name: "table",
      title: "Table",
      fields: [
        { name: "headerRows", type: "number" },
        { name: "alignment", type: "array" },
        {
          name: "rows",
          type: "array",
          of: [
            {
              type: "object",
              name: "row",
              fields: [
                {
                  name: "cells",
                  type: "array",
                  of: [
                    {
                      type: "object",
                      name: "cell",
                      fields: [
                        {
                          name: "value",
                          type: "array",
                          // a cell is a line of text: Markdown's tables hold no lists or headings
                          of: [
                            { type: "block", styles: [{ name: "normal" }], lists: [] },
                            { type: "image" },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
  inlineObjects: [{ name: "image", title: "Image", fields: imageFields }],
} as const satisfies SchemaDefinition;

/** Every `_type` the schema holds at block level (`block` for text blocks). */
export const blockTypes: ReadonlySet<string> = new Set([
  "block",
  ...schemaDefinition.blockObjects.map((type) => type.name),
]);
