// The kinds of storage over the `s3` backend: what their forms take, the spec they make, and that
// it opens. R2 is S3's API at an address made of the Cloudflare account's id.

import type { StorageTexts, StorageType } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };
import { r2Endpoint, storageTypes } from "../src/storage-type.js";

const types = storageTypes().map((c) => (c as unknown as { create(): StorageType }).create());
const r2 = types.find((t) => t.id === "r2") as StorageType;
const ctx = { t: async (_: string, english: string) => english } as unknown as StorageTexts;

const ID = "0123456789abcdef0123456789abcdef";
const AT = `https://${ID}.r2.cloudflarestorage.com`;
const values = {
  account: ID,
  bucket: "photos",
  prefix: "/2026/",
  accessKeyId: "key",
  secretAccessKey: "vault:system.files/r2-photos.secretAccessKey",
};

test("the kinds are S3 and R2, both of the s3 backend", () => {
  expect(types.map(({ id, backend }) => [id, backend])).toEqual([
    ["s3", "s3"],
    ["r2", "s3"],
  ]);
});

test.each([
  [ID, AT],
  [` ${ID.toUpperCase()} `, AT],
  [AT, AT],
  [`${AT}/photos`, AT],
  [`https://${ID}.eu.r2.cloudflarestorage.com/`, `https://${ID}.eu.r2.cloudflarestorage.com`],
  ["my account", undefined],
  ["https://pub-1.r2.dev", undefined],
  [`https://${ID}.r2.cloudflarestorage.com.example`, undefined],
  ["", undefined],
])("R2's address for %j is %j", async (account, endpoint) => {
  expect(r2Endpoint(account)).toBe(endpoint);
  expect((await r2.validate?.({ ...values, account }, ctx))?.name).toBe(
    endpoint ? undefined : "account",
  );
});

test("an R2 bucket is an S3 connection, and its form shows it again", () => {
  const spec = r2.toSpec(values, { name: "r2-photos" });
  expect(spec).toEqual({
    backend: "s3",
    s3: {
      endpoint: AT,
      region: "auto",
      bucket: "photos",
      prefix: "2026",
      pathStyle: true,
      accessKeyId: "key",
      secretAccessKey: values.secretAccessKey,
    },
  });
  expect(r2.fromSpec(spec)).toEqual({ ...values, prefix: "2026" });
  expect(r2.describe(spec)).toBe("r2: photos/2026");
  const eu = `https://${ID}.eu.r2.cloudflarestorage.com`;
  expect(r2.fromSpec(r2.toSpec({ ...values, account: eu }, { name: "m" })).account).toBe(eu);
});

test("a mount declared without its connection opens an empty form", () => {
  const spec = { backend: "s3", type: "r2" };
  expect(r2.fromSpec(spec)).toEqual({
    account: "",
    bucket: "",
    prefix: "",
    accessKeyId: "",
    secretAccessKey: "",
  });
  expect(r2.describe(spec)).toBe("r2");
});

test("another account needs its secret again", () => {
  expect(r2.parameters.filter((p) => p.identity).map((p) => p.name)).toContain("account");
});

test.each(Object.entries({ de, fr, ru }))("%s has every text of R2's form", (_, texts) => {
  const wanted = ["storages.r2.title", "storages.r2.help", "error.not-r2-account"];
  for (const { name, ...parameter } of r2.parameters)
    for (const part of ["label", "placeholder", "help"] as const)
      if (parameter[part]) wanted.push(`storages.r2.${name}.${part}`);
  expect(wanted.filter((key) => !(key in texts))).toEqual([]);
});
