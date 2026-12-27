// What the measured application runs: the fragments of the scanned documents' one (../hosts/), with
// the search left out at first. The run installs it once the files are read, so that making its
// index is measured apart from reading them, and turns recognition and the other two indexes on one
// after the other. A fragment of its own (`Work`, `Read`) has the chain work without the search.

import {
  type AnyFragment,
  type Application,
  command,
  defineFragment,
  newCatalog,
  withServer,
} from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import buildRuntime from "@statewalker/fragment.build";
import { CONTENT, type ContentRow, Products } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import ocrRuntime from "@statewalker/fragment.ocr";
import { ID as OCR, RECOGNIZE } from "@statewalker/fragment.ocr/api";
import { server as ocrServer } from "@statewalker/fragment.ocr/server";
import pdfRuntime from "@statewalker/fragment.pdf";
import { server as pdfServer } from "@statewalker/fragment.pdf/server";
import searchRuntime from "@statewalker/fragment.search";
import { MEANING, PARTS, ID as SEARCH } from "@statewalker/fragment.search/api";
import { server as searchServer } from "@statewalker/fragment.search/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const ID = "org.statewalker.pdf.tests-chain";
const declared = declare(ID);
const Project = { project: s.string() };

/** Has the chain work on a project, for some seconds at most: whether nothing is left. `again`:
 * these files are read once more ("": all). */
export const Work = declared.command("work", {
  title: "Work on a project",
  input: { ...Project, again: s.optional(s.array(s.string())) },
  output: s.object({ done: s.boolean() }),
});
/** The files the chain has read, or why it could not. */
export const Read = declared.command("read", {
  title: "The files read",
  access: "read",
  input: Project,
  output: s.object({
    files: s.array(s.object({ path: s.string(), unread: s.optional(s.string()) })),
  }),
});

/** How long `Work` waits: a request of minutes would be given up. */
const WAIT_MS = 5000;

const chain = defineFragment({
  id: ID,
  title: "The chain at work (tests)",
  requires: [Products],
  contributes: [
    command(Work, async (ctx, { project, again }) => {
      const products = ctx.workspace.requireFor(Products, undefined);
      const asked = again?.length
        ? Promise.all(
            again.map((path) =>
              products.ready(project, undefined, { force: true, ...(path ? { path } : {}) }),
            ),
          )
        : products.ready(project);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<false>((r) => {
        timer = setTimeout(() => r(false), WAIT_MS);
      });
      const done = await Promise.race([asked.then(() => true), late]);
      clearTimeout(timer);
      asked.catch(() => {});
      return { done };
    }),
    command(Read, async (ctx, { project }) => {
      const rows = await ctx.workspace
        .requireFor(Products, undefined)
        .rows<ContentRow>(project, CONTENT);
      return {
        files: rows.map(({ path, value }) => ({
          path,
          ...("unread" in value ? { unread: value.unread } : {}),
        })),
      };
    }),
  ],
});

const files = withServer(filesRuntime, filesServer);
const build = withServer(buildRuntime, buildServer);
const search = withServer(searchRuntime, searchServer);
const pdf = withServer(pdfRuntime, pdfServer);
const ocr = withServer(ocrRuntime, ocrServer);

const first: AnyFragment[] = [l10n, workbench, files, jobs, build, ocr, pdf, chain];

export const setApp: Application = {
  id: "org.statewalker.pdf.tests-set",
  version: "1.0.0",
  title: "The set of PDFs (tests)",
  fragments: first.map((f) => f.id),
  settings: {
    [`${OCR}/${RECOGNIZE}`]: false,
    [`${SEARCH}/${MEANING}`]: false,
    [`${SEARCH}/${PARTS}`]: false,
  },
};

export const catalog = newCatalog([setApp], [...first, search]);
