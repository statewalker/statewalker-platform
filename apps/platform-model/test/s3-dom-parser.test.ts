// The S3 backend's DOMParser for a Worker (src/storage/s3/dom-parser.ts), with the test apps/files
// had for it (statewalker-root#827): the AWS SDK's browser XML parser, run over it, reads S3's
// answers as the SDK's own parser (Node's) does.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installDomParser, parseXmlDocument } from "../src/storage/s3/dom-parser.ts";

// @aws-sdk/xml-builder as @aws-sdk/core (a dependency of client-s3) resolves it.
const require1 = createRequire(createRequire(import.meta.url).resolve("@aws-sdk/client-s3"));
const xmlBuilder = createRequire(require1.resolve("@aws-sdk/core")).resolve("@aws-sdk/xml-builder");
const esm = join(dirname(xmlBuilder), "..", "dist-es");
type Parse = (xml: string) => unknown;
const browserParser = async (): Promise<Parse> =>
  ((await import(pathToFileURL(join(esm, "xml-parser.browser.js")).href)) as { parseXML: Parse })
    .parseXML;
const nodeParser = async (): Promise<Parse> =>
  ((await import(pathToFileURL(join(esm, "xml-parser.js")).href)) as { parseXML: Parse }).parseXML;

const SAMPLES = [
  `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>b</Name><Prefix>p/</Prefix><KeyCount>2</KeyCount><MaxKeys>1000</MaxKeys><Delimiter>/</Delimiter><IsTruncated>false</IsTruncated><Contents><Key>p/a &amp; b.txt</Key><LastModified>2026-12-08T09:00:00.000Z</LastModified><ETag>&quot;abc&quot;</ETag><Size>5</Size><StorageClass>STANDARD</StorageClass></Contents><Contents><Key>p/caf&#233;.md</Key><Size>0</Size></Contents><CommonPrefixes><Prefix>p/dir/</Prefix></CommonPrefixes></ListBucketResult>`,
  `<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message><Key>x</Key><RequestId></RequestId></Error>`,
  `<CopyObjectResult><LastModified>2026-12-08T09:00:00Z</LastModified><ETag>"e"</ETag></CopyObjectResult>`,
  `<InitiateMultipartUploadResult>\n  <Bucket>b</Bucket>\n  <Key>k</Key>\n  <UploadId>u-1</UploadId>\n</InitiateMultipartUploadResult>`,
  `<ListBucketResult><Name>b</Name><Prefix></Prefix><Contents><Key><![CDATA[a<b]]></Key></Contents></ListBucketResult>`,
];

describe("the server half's DOMParser", () => {
  // Node has neither DOMParser nor Node: installed for these tests, as in a Worker, then removed.
  beforeAll(() => installDomParser());
  afterAll(() => {
    Reflect.deleteProperty(globalThis, "DOMParser");
    Reflect.deleteProperty(globalThis, "Node");
  });
  it("gives the SDK's browser parser what its Node parser reads", async () => {
    const browser = await browserParser();
    const node = await nodeParser();
    for (const xml of SAMPLES) expect(browser(xml)).toEqual(node(xml));
  });

  it("reports bad XML as a parsererror", () => {
    for (const bad of ["<a><b></a>", "<a>", "text", "<a></a><b></b>"])
      expect(parseXmlDocument(bad).getElementsByTagName("parsererror").length).toBe(1);
    expect(parseXmlDocument("<a x='1'>t</a>").documentElement.attributes).toEqual([
      { name: "x", value: "1" },
    ]);
  });
});
