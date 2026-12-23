// The "s3" files backend without a bucket: importing the package registers it, a spec without a
// connection is refused with the reason, S3 errors read as one line, and the DOMParser stand-in
// reads the XML S3 answers.

import { filesBackends, openFiles } from "@statewalker/core.sdk/files";
import { expect, test } from "vitest";
import { describeS3Error, installDomParser } from "../src/backend.js";

test("importing ./backend registers the s3 backend", () => {
  expect(filesBackends()).toContain("s3");
});

test("a spec without a connection is refused with the reason", async () => {
  await expect(openFiles({ backend: "s3" } as never, {} as never)).rejects.toThrow(
    /needs a connection/,
  );
});

test("an S3 error reads as one line: name, HTTP status, message", () => {
  const error = Object.assign(new Error("Access Denied"), {
    name: "AccessDenied",
    $metadata: { httpStatusCode: 403 },
  });
  expect(describeS3Error(error)).toBe("AccessDenied (HTTP 403) Access Denied");
  expect(describeS3Error("plain")).toBe("plain");
  // Node, for a host with several addresses of which none answers
  const none = Object.assign(new AggregateError([]), { code: "ECONNREFUSED" });
  expect(describeS3Error(none)).toBe("AggregateError ECONNREFUSED");
});

test("the DOMParser stand-in reads a listing S3 answers", () => {
  const g = globalThis as { DOMParser?: unknown };
  const had = g.DOMParser;
  delete g.DOMParser;
  try {
    installDomParser();
    const Parser = g.DOMParser as new () => {
      parseFromString(xml: string, type: string): { documentElement: XmlNode };
    };
    const doc = new Parser().parseFromString(
      '<?xml version="1.0"?><ListBucketResult a="1"><Name>b&amp;c</Name><Contents><Key><![CDATA[x/y.md]]></Key></Contents></ListBucketResult>',
      "application/xml",
    );
    const root = doc.documentElement;
    expect(root.nodeName).toBe("ListBucketResult");
    const name = root.childNodes.find((n) => n.nodeName === "Name");
    expect(name?.textContent).toBe("b&c");
    const key = root.childNodes.find((n) => n.nodeName === "Contents")?.childNodes[0];
    expect(key?.textContent).toBe("x/y.md");
  } finally {
    g.DOMParser = had;
  }
});

interface XmlNode {
  nodeName: string;
  textContent: string;
  childNodes: XmlNode[];
}
