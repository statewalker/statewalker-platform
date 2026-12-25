// draftText: an editor's text bound to a draft field (ADR surface-data-and-editor-races, decision
// 3a; statewalker/statewalker-root#906). Typing not yet sent wins over a remote text: it is sent at
// once, and the remote text is not applied over it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftText, type InstanceContext } from "../src/client-half.js";

function setup(initial = "v1") {
  const writes: unknown[] = [];
  const applied: string[] = [];
  const context = { write: (_prop: string, value: unknown) => writes.push(value) };
  const draft = draftText(context as unknown as InstanceContext, "text", initial, (t) =>
    applied.push(t),
  );
  return { draft, writes, applied };
}

describe("draftText", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("a remote text arriving while typing is unsent keeps the typing and sends it", () => {
    const { draft, writes, applied } = setup();
    draft.local("v1 typed");
    draft.remote("v2 from another writer");
    expect(draft.text).toBe("v1 typed");
    expect(applied).toEqual([]);
    expect(writes).toEqual(["v1 typed"]);
    vi.advanceTimersByTime(200);
    expect(writes).toEqual(["v1 typed"]);
  });

  it("a remote text with no typing pending is applied", () => {
    const { draft, applied } = setup();
    draft.remote("v2 from another writer");
    expect(draft.text).toBe("v2 from another writer");
    expect(applied).toEqual(["v2 from another writer"]);
  });

  it("once typing is sent, a newer remote text is applied", () => {
    const { draft, writes, applied } = setup();
    draft.local("v1 typed");
    vi.advanceTimersByTime(200);
    expect(writes).toEqual(["v1 typed"]);
    draft.remote("v1 typed"); // the echo
    draft.remote("v2 from another writer");
    expect(applied).toEqual(["v2 from another writer"]);
  });

  it("the echo of an earlier write, arriving during newer typing, is ignored", () => {
    const { draft, writes, applied } = setup();
    draft.local("a");
    draft.flush();
    draft.local("ab");
    draft.remote("a");
    expect(draft.text).toBe("ab");
    expect(applied).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(writes).toEqual(["a", "ab"]);
  });

  it("an editor nobody typed in writes nothing when it closes", () => {
    const { draft, writes } = setup();
    draft.flush();
    draft.remote("v2 from another writer");
    draft.flush();
    expect(writes).toEqual([]);
  });

  it("typing taken back before it is sent writes nothing, and holds no remote text off", () => {
    const { draft, writes, applied } = setup();
    draft.local("v1 typed");
    draft.local("v1");
    draft.remote("v2 from another writer");
    vi.advanceTimersByTime(200);
    expect(writes).toEqual([]);
    expect(applied).toEqual(["v2 from another writer"]);
  });

  it("the text before another writer's is written when typed again", () => {
    const { draft, writes } = setup();
    draft.local("mine");
    draft.flush();
    draft.remote("mine"); // the echo
    draft.remote("theirs");
    draft.local("mine");
    draft.flush();
    expect(writes).toEqual(["mine", "mine"]);
  });
});
