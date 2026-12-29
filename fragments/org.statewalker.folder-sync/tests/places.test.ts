// Which folders are the same place, by what their mounts say of their storages.

import type { Workspace } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { clashOf, placeOf } from "../src/places.js";

const S3 = { endpoint: "https://s3.test", region: "r", bucket: "b", accessKeyId: "k" };
const SPECS: Record<string, object> = {
  bucket: { backend: "s3", type: "s3", s3: S3 },
  docs: { backend: "s3", type: "s3", s3: { ...S3, prefix: "docs/" } },
  notes: { backend: "s3", type: "s3", s3: { ...S3, prefix: "notes" } },
  key: { backend: "s3", s3: { ...S3, endpoint: "https://s3.test/", accessKeyId: "k2" } },
  other: { backend: "s3", type: "s3", s3: { ...S3, bucket: "c" } },
  disk: { backend: "node", root: "/d" },
  inDisk: { backend: "node", root: "/d/docs" },
};
const workspace = {
  mounts: () =>
    Object.entries(SPECS).map(([name, spec]) => ({
      name,
      root: `resource://${name}`,
      require: () => ({ spec }),
    })),
} as unknown as Workspace;
const side = (mount: string, path = "") => ({ mount, path });
const clash = (a: string, b: string) => clashOf(workspace, [], { id: "", a: side(a), b: side(b) });

test("a bucket and a folder of it overlap, whoever signs in; two folders of it do not", () => {
  expect(clash("bucket", "docs")).toBe("overlap");
  expect(clash("bucket", "key")).toBe("overlap");
  expect(clash("disk", "inDisk")).toBe("overlap");
  expect(clash("docs", "notes")).toBeUndefined();
  expect(clash("bucket", "other")).toBeUndefined();
  expect(clash("bucket", "disk")).toBeUndefined();
  expect(placeOf(workspace, side("docs", "x"))).toEqual(placeOf(workspace, side("key", "docs/x")));
});
