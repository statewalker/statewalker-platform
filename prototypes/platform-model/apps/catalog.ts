// PROTOTYPE: what this host can run: the applications and every fragment, bundled with the Worker.

import explorer from "../fragments/explorer/index.ts";
import files from "../fragments/files/index.ts";
import image from "../fragments/image/index.ts";
import markdown from "../fragments/markdown/index.ts";
import pdf from "../fragments/pdf/index.ts";
import { newCatalog } from "../src/model/catalog.ts";
import { notesApp } from "./notes.ts";

export const catalog = newCatalog([notesApp], [files, markdown, image, explorer, pdf]);
