import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** A README's diagrams, put into the page: a site builds the images of its Markdown, and leaves the
 * `src` of raw HTML, which this page is, as it stands. `folder` is where the page is written. */
export const inlineImages = (html: string, folder: string) =>
  html.replace(/(<img\b[^>]*?\bsrc=")([^":]+\.svg)"/g, (_, before: string, src: string) => {
    const svg = readFileSync(resolve(folder, decodeURIComponent(src)));
    return `${before}data:image/svg+xml;base64,${svg.toString("base64")}"`;
  });
