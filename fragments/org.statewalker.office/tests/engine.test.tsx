// @vitest-environment jsdom
// The Word engine itself (`patches/react-docx.patch`): which paragraphs can be typed in.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
  DocxEditorViewer,
  type ParsedDocxDocument,
  parseDocxForViewer,
  setWasmSource,
  useDocxEditor,
} from "@extend-ai/react-docx";
import { cleanup, render, waitFor } from "@testing-library/react";
import { strToU8, zipSync } from "fflate";
import { afterEach, expect, test } from "vitest";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const M = "http://schemas.openxmlformats.org/officeDocument/2006/math";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";

const text = (words: string) => `<w:r><w:t xml:space="preserve">${words}</w:t></w:r>`;
const CONTROL = `<w:sdt><w:sdtPr><w:tag w:val="client"/><w:text/></w:sdtPr><w:sdtContent>${text("Anne")}</w:sdtContent></w:sdt>`;
const FORMULA = "<m:oMath><m:r><m:t>a+b</m:t></m:r></m:oMath>";

const wordFile = (...paragraphs: string[]) =>
  zipSync({
    "[Content_Types].xml": strToU8(
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${MAIN}"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/document.xml": strToU8(
      `<w:document xmlns:w="${W}" xmlns:m="${M}"><w:body>${paragraphs.map((p) => `<w:p>${p}</w:p>`).join("")}</w:body></w:document>`,
    ),
  });

function Engine({ document }: { document: ParsedDocxDocument }) {
  return <DocxEditorViewer editor={useDocxEditor({ document })} mode="edit" />;
}

afterEach(cleanup);

test("a paragraph with a form control can be typed in, also beside a formula (#1103)", async () => {
  const bytes = wordFile(
    text("With a control: ") + CONTROL,
    text("With a formula: ") + FORMULA,
    text("With both: ") + CONTROL + FORMULA,
  );
  const wasm = createRequire(import.meta.url).resolve("@extend-ai/react-docx/docx_wasm_bg.wasm");
  setWasmSource(new Uint8Array(readFileSync(wasm)));
  const document = await parseDocxForViewer(bytes.slice().buffer as ArrayBuffer, {
    useWorker: false,
  });
  const { container } = render(<Engine document={document} />);
  const typedIn = () =>
    [...container.querySelectorAll("[data-docx-paragraph-host]")].map((p) =>
      p.getAttribute("contenteditable"),
    );
  await waitFor(() => expect(typedIn()).toHaveLength(3), { timeout: 10_000 });
  expect(typedIn()).toEqual(["true", "true", "true"]);
}, 20_000);
