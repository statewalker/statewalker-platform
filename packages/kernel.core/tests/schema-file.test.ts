import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  featureManifestSchemaV1,
  fragmentAspectSchemaV1,
  fragmentManifestSchemaV1,
  runtimeConfigurationSchemaV1,
} from "../src/index.js";

describe("the shipped manifest schema", () => {
  it("is the schema the kernel validates fragment.jsonc with", () => {
    const file = resolve(import.meta.dirname, "../schemas/fragment.v1.schema.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(fragmentManifestSchemaV1);
  });

  it("is JSON Schema 2020-12 with no namespace key", () => {
    expect(fragmentManifestSchemaV1.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(Object.keys(fragmentManifestSchemaV1.properties)).not.toContain("namespace");
  });
});

describe("the shipped aspect schema", () => {
  it("is the schema the kernel validates aspect files with", () => {
    const file = resolve(import.meta.dirname, "../schemas/fragment-aspect.v1.schema.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(fragmentAspectSchemaV1);
  });

  it("is JSON Schema 2020-12", () => {
    expect(fragmentAspectSchemaV1.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  });
});

describe("the shipped feature schema", () => {
  it("is the schema feature.jsonc is read with", () => {
    const file = resolve(import.meta.dirname, "../schemas/feature.v1.schema.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(featureManifestSchemaV1);
  });
});

describe("the shipped runtime configuration schema", () => {
  it("is the schema an app runtime's document is checked with", () => {
    const file = resolve(import.meta.dirname, "../schemas/runtime-configuration.v1.schema.json");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(runtimeConfigurationSchemaV1);
  });
});
