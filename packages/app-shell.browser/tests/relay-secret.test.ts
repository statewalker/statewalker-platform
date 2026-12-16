// statewalker/statewalker-platform#114: a server launch gives its pages the relay secret in the URL
// hash only; the page takes it out before the app reads its own URL state there, and keeps it for
// the tab.
import { describe, expect, it } from "vitest";
import { takeRelaySecret } from "../src/endpoints.js";

function tab(hash: string) {
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  };
  const replaced: string[] = [];
  const where = { hash, pathname: "/app/", search: "?x=1" };
  const take = () => takeRelaySecret(where, storage, (url) => replaced.push(url));
  return { where, take, replaced, stored };
}

describe("takeRelaySecret", () => {
  it("takes the secret out of the hash, keeping the app's own state there", () => {
    const t = tab("#relay=abc_DEF-123&?views=notes");
    expect(t.take()).toBe("abc_DEF-123");
    expect(t.replaced).toEqual(["/app/?x=1#?views=notes"]);
  });

  it("leaves no hash when the secret was all of it", () => {
    const t = tab("#relay=s3cret");
    expect(t.take()).toBe("s3cret");
    expect(t.replaced).toEqual(["/app/?x=1"]);
  });

  it("keeps it for the tab: a reload, with no hash, still has it", () => {
    const t = tab("#relay=s3cret");
    t.take();
    t.where.hash = "";
    expect(t.take()).toBe("s3cret");
    expect(t.replaced).toHaveLength(1);
  });

  it("has none in a tab the launch did not open, and leaves its hash alone", () => {
    const t = tab("#?views=notes");
    expect(t.take()).toBeUndefined();
    expect(t.replaced).toEqual([]);
  });
});
