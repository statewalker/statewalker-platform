// Adapter tokens named by id, and handles that follow the registry (statewalker-root#734).
// An app runtime registers lazy stand-ins from stored snapshots, where a token is only its id; the
// fragment's code later registers the real factory under its token class. Handles must then see
// the registry as it is now, not as it was when they first looked.

import { describe, expect, it } from "vitest";
import { Adaptable } from "../public/types/adaptable.js";
import { AdaptersRegistry, adapterIdOf } from "../public/types/adapters-registry.js";

class TestResource extends Adaptable {
  constructor(private readonly _registry: AdaptersRegistry) {
    super();
  }
  protected get adapterLevel() {
    return "resource" as const;
  }
  protected get adaptersRegistry() {
    return this._registry;
  }
}

abstract class FileContent {
  static readonly adapterId = "org.example.fragment-files/FileContent";
  abstract read(): Promise<string>;
}

class Untagged {
  read() {
    return "untagged";
  }
}

describe("AdaptersRegistry: tokens named by id", () => {
  it("gives a token's id, and none for a token without one", () => {
    expect(adapterIdOf(FileContent)).toBe("org.example.fragment-files/FileContent");
    expect(adapterIdOf(Untagged)).toBeUndefined();
  });

  it("resolves a token through a factory registered under its id", async () => {
    const registry = new AdaptersRegistry();
    registry.register("resource", "org.example.fragment-files/FileContent", () => ({
      read: async () => "by id",
    }));
    const adapter = new TestResource(registry).getAdapter(FileContent);
    expect(await adapter?.read()).toBe("by id");
  });

  it("a registration under the token class replaces the one under its id, and its removal leaves none", async () => {
    const registry = new AdaptersRegistry();
    registry.register("resource", "org.example.fragment-files/FileContent", () => ({
      read: async () => "stand-in",
    }));
    const off = registry.register("resource", FileContent, () => ({ read: async () => "real" }));
    expect(await new TestResource(registry).getAdapter(FileContent)?.read()).toBe("real");
    off();
    expect(new TestResource(registry).getAdapter(FileContent)).toBeNull();
  });
});

describe("Adaptable: handles follow the registry", () => {
  it("a handle drops a cached adapter once its token's registration changes", async () => {
    const registry = new AdaptersRegistry();
    const resource = new TestResource(registry);
    const off = registry.register("resource", FileContent, () => ({ read: async () => "first" }));
    expect(await resource.getAdapter(FileContent)?.read()).toBe("first");
    off();
    expect(resource.getAdapter(FileContent)).toBeNull();
    registry.register("resource", FileContent, () => ({ read: async () => "second" }));
    expect(await resource.getAdapter(FileContent)?.read()).toBe("second");
  });

  it("keeps the instances of tokens whose registration did not change", () => {
    const registry = new AdaptersRegistry();
    const resource = new TestResource(registry);
    registry.register("resource", Untagged, () => new Untagged());
    const before = resource.getAdapter(Untagged);
    registry.register("resource", FileContent, () => ({ read: async () => "other" }));
    expect(resource.getAdapter(Untagged)).toBe(before);
  });
});
