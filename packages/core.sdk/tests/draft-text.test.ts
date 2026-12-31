// draftText: an editor's text bound to a field several people write in place
// (statewalker-platform#915; it was "typing not yet sent wins", statewalker/statewalker-root#906).
// Two or more pages type into one text over a wire that takes time; nothing either types is lost.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftText, type WriteAnswer } from "../src/client-half.js";

/** The runtime's text, as its hub keeps it: a write made over a version someone else has changed
 * since is refused. Frames take `wire` ms each way. */
function runtime(text: string, wire = 40) {
  const state = { text, version: 0, by: "" };
  const pages: { hear(): void; text: string; version: number }[] = [];
  const say = () => {
    for (const p of pages) {
      const { text, version } = state;
      setTimeout(() => {
        Object.assign(p, { text, version });
        p.hear();
      }, wire);
    }
  };
  return {
    state,
    /** An app's own write (an agent's edit). */
    write(text: string) {
      Object.assign(state, { text, version: state.version + 1, by: "app" });
      say();
    },
    page(name: string) {
      const at = { hear: () => {}, text: state.text, version: state.version };
      pages.push(at);
      const screen = { text: state.text, applied: [] as string[], writes: [] as string[] };
      const draft = draftText(
        {
          server: () => at.text,
          write: (_prop, value) => {
            const base = at.version;
            screen.writes.push(String(value));
            return new Promise<WriteAnswer>((resolve) =>
              setTimeout(() => {
                const stale = state.version > base && state.by !== name;
                if (!stale) {
                  Object.assign(state, { text: value, version: state.version + 1, by: name });
                  say();
                }
                setTimeout(
                  () => resolve(stale ? { accepted: false, refusal: "stale" } : { accepted: true }),
                  wire,
                );
              }, wire),
            );
          },
        },
        "text",
        state.text,
        (t) => {
          screen.text = t;
          screen.applied.push(t);
        },
      );
      at.hear = () => draft.remote(at.text);
      const type = (change: (text: string) => string) => {
        screen.text = change(screen.text);
        draft.local(screen.text);
      };
      return { draft, screen, type };
    },
  };
}

describe("draftText", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([15, 60, 200])(
    "two people type at once: both sentences are whole (%i ms)",
    async (wire) => {
      const r = runtime("Roof: larch or slate.\n\nThe end.", wire);
      const [alice, bob] = [r.page("alice"), r.page("bob")];
      const said = [
        "Alice: we meet on Monday, the coffee is on me.",
        "(Bob: slate is out of stock)",
      ];
      for (let i = 0; i < 46; i++) {
        const [a, b] = [said[0]?.[i], said[1]?.[i]];
        // each where their own sentence stands now, at the cursor
        if (a) alice.type((t) => t.replace(/$/, a));
        if (b) bob.type((t) => t.replace(/slate(.{0,60})\.\n/, (_, s) => `slate${s}${b}.\n`));
        await vi.advanceTimersByTimeAsync(37);
      }
      await vi.advanceTimersByTimeAsync(5000);
      expect(r.state.text).toBe(`Roof: larch or slate${said[1]}.\n\nThe end.${said[0]}`);
      expect(alice.screen.text).toBe(r.state.text);
      expect(bob.screen.text).toBe(r.state.text);
    },
  );

  it("a text changed elsewhere while typing is unsent keeps both", async () => {
    const r = runtime("one\ntwo\n");
    const p = r.page("p");
    p.type((t) => `${t}typed`);
    r.write("ONE\ntwo\n");
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.state.text).toBe("ONE\ntwo\ntyped");
    expect(p.screen.text).toBe("ONE\ntwo\ntyped");
  });

  it("one person's own typing is never given back to the editor", async () => {
    const r = runtime("");
    const p = r.page("p");
    for (const c of "a long sentence, typed quickly") {
      p.type((t) => t + c);
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(p.screen.applied).toEqual([]);
    expect(r.state.text).toBe("a long sentence, typed quickly");
  });

  it("an editor nobody typed in writes nothing, whatever its line ends", async () => {
    const r = runtime("one\r\ntwo\r\n");
    const p = r.page("p");
    p.draft.local("one\ntwo\n");
    p.draft.flush();
    r.write("theirs");
    await vi.advanceTimersByTimeAsync(1000);
    p.draft.flush();
    expect(p.screen.writes).toEqual([]);
    expect(p.screen.text).toBe("theirs");
  });

  it("a text with Windows line ends keeps them", async () => {
    const r = runtime("one\r\ntwo\r\n");
    const p = r.page("p");
    p.draft.local("one\n2\n");
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.state.text).toBe("one\r\n2\r\n");
    expect(p.screen.applied).toEqual([]);
  });

  it("what was typed as the editor closes is written, over someone else's change too", async () => {
    const r = runtime("one\ntwo\n");
    const p = r.page("p");
    p.type((t) => `${t}last words`);
    r.write("ONE\ntwo\n");
    p.draft.flush();
    p.draft.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.state.text).toBe("ONE\ntwo\nlast words");
    expect(p.screen.applied).toEqual([]);
  });

  it("a Save waits until what was typed is taken", async () => {
    const r = runtime("one\n");
    const p = r.page("p");
    const saved: string[] = [];
    p.draft.sent(() => saved.push(r.state.text));
    expect(saved).toEqual(["one\n"]);
    p.type((t) => `${t}two\n`);
    r.write("ONE\n");
    p.draft.sent(() => saved.push(r.state.text));
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual(["one\n", "ONE\ntwo\n"]);
  });

  it("a page that gives no answer: the last text written stands", () => {
    const writes: unknown[] = [];
    const draft = draftText({ write: (_, v) => void writes.push(v) }, "text", "a", () => {});
    draft.local("ab");
    draft.flush();
    draft.remote("ab");
    draft.local("abc");
    draft.remote("ab");
    draft.flush();
    expect(writes).toEqual(["ab", "abc"]);
  });

  it("a write refused for good is not sent again", async () => {
    const write = vi.fn(async () => ({ accepted: false, refusal: "gone" }));
    const draft = draftText({ write, server: () => "a" }, "text", "a", () => {});
    draft.local("ab");
    await vi.advanceTimersByTimeAsync(2000);
    expect(write).toHaveBeenCalledTimes(1);
    expect(draft.text).toBe("ab");
  });
});
