// What the host test application runs: the PDF fragment with text recognition, the chain that reads
// a project's files and the search that finds them, host-free.

import { type AnyFragment, type Application, newCatalog, withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import ocrRuntime from "@statewalker/fragment.ocr";
import { server as ocrServer } from "@statewalker/fragment.ocr/server";
import pdfRuntime from "@statewalker/fragment.pdf";
import { server as pdfServer } from "@statewalker/fragment.pdf/server";
import searchRuntime from "@statewalker/fragment.search";
import { server as searchServer } from "@statewalker/fragment.search/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const files = withServer(filesRuntime, filesServer);
const build = withServer(buildRuntime, buildServer);
const search = withServer(searchRuntime, searchServer);
const pdf = withServer(pdfRuntime, pdfServer);
const ocr = withServer(ocrRuntime, ocrServer);

const fragments: AnyFragment[] = [l10n, workbench, files, jobs, build, search, ocr, pdf];

export const scansApp: Application = {
  id: "org.statewalker.pdf.tests-scans",
  version: "1.0.0",
  title: "Scans (tests)",
  fragments: fragments.map((f) => f.id),
};

export const catalog = newCatalog([scansApp], fragments);
