// Recordings transcribed in an application, each run as the job a person starts. The smallest model
// hears them (setup.ts); inside workerd the tests have no shipped files, and the kitchen sink does it.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Subscriber } from "@statewalker/core.host/testing";
import { FileActionsFor, OpenResource } from "@statewalker/system.files/api";
import { describe, expect, test, vi } from "vitest";
import { ID, LISTEN } from "../src/api.js";
import { AT, application, IN_WORKERD } from "./application.js";

const SPEECH = join(
  import.meta.dirname ?? "",
  "../node_modules/.cache/speech-tests/shipped/org.statewalker.transcripts",
);
const fixture = (name: string) => readFile(join(import.meta.dirname, "fixtures", name));
/** The words, whatever signs a model puts between them. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .replace(/\s+/g, " ");
const ASK = "ask not what your country can do for you ask what you can do for your country";

describe.skipIf(IN_WORKERD)("with a speech model", () => {
  /** The application, which ships the model. */
  async function speaking(options: Parameters<typeof application>[0] = {}) {
    const { mkdtemp, symlink } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const shipped = await mkdtemp(join(tmpdir(), "transcripts-"));
    await symlink(SPEECH, join(shipped, "org.statewalker.transcripts"));
    return application({ shipped, ...options });
  }

  test("a recording becomes a text with its times beside it, and subtitles without hearing it again", async () => {
    let heard = 0;
    const { run, write, read, names, ended } = await speaking({
      dies: () => {
        heard++;
        return false;
      },
    });
    await write("speech.m4a", await fixture("speech.m4a"));
    const { job } = await run.transcribe({ file: `${AT}/speech.m4a` });
    expect(await ended(job)).toMatchObject({
      status: "complete",
      output: { uri: `${AT}/speech.md` },
    });
    const text = await read("speech.md");
    expect(text).toMatch(/^# speech\n\n\*.*speech\.m4a \(0:11\).*\*\n\n\*\*0:00\*\* /);
    expect(plain(text)).toContain(ASK);
    const calls = heard;
    expect(calls).toBeGreaterThan(0);

    await write("speech.srt", new TextEncoder().encode("mine"));
    const again = await run.transcribe({ file: `${AT}/speech.m4a`, format: "srt" });
    await ended(again.job);
    expect(await read("speech 2.srt")).toMatch(/^1\n00:00:00,\d{3} --> 00:00:\d\d,\d{3}\n/);
    expect(heard).toBe(calls);
    // nothing is replaced
    expect(await read("speech.srt")).toBe("mine");
    expect(await names()).toEqual(["speech 2.srt", "speech.m4a", "speech.md", "speech.srt"]);
  }, 120_000);

  test("it goes on with the piece that was not heard when its Worker ends, and says nothing twice", async () => {
    // the speech three times, each in a piece of its own
    const { end, pcm, wav } = await threeTimes();
    let calls = 0;
    // four files of the model, the first piece, the second; then what was heard of it gets lost
    const { run, write, read, ended } = await speaking({ dies: () => ++calls === 7 });
    await write("long.wav", wav(pcm));
    const { job } = await run.transcribe({
      file: `${AT}/long.wav`,
      language: "en",
      name: "Talk.md",
    });
    expect(await ended(job)).toMatchObject({ status: "complete" });
    expect(calls).toBe(7 + 4 + 3);
    const text = await read("Talk.md");
    expect(plain(text).split(ASK)).toHaveLength(4);
    expect(text).toContain("# Talk\n");
    expect(end).toBe(63);
  }, 120_000);

  test("one that can't be heard says why, and no file is made", async () => {
    const { run, write, names, ended } = await speaking();
    await write("text.mp3", new TextEncoder().encode("no sound at all, only some words"));
    await write("quiet.wav", (await threeTimes()).wav(new Float32Array(5 * 16_000)));
    for (const name of ["text.mp3", "quiet.wav"]) {
      const { job } = await run.transcribe({ file: `${AT}/${name}` });
      expect(await ended(job), name).toMatchObject({
        status: "complete",
        output: { nothing: true },
      });
    }
    expect(await names()).toEqual(["quiet.wav", "text.mp3"]);
  }, 60_000);

  test("what is asked wrongly is refused at once", async () => {
    const { run, write } = await speaking();
    await write("speech.mp3", await fixture("speech.mp3"));
    const file = `${AT}/speech.mp3`;
    await expect(run.transcribe({ file, language: "xx" })).rejects.toMatchObject({
      code: "no-such-language",
    });
    await expect(run.transcribe({ file: `${AT}/none.mp3` })).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(run.transcribe({})).rejects.toMatchObject({ code: "no-selection" });
  });

  test("the menu of a recording offers it, in the person's language, and of nothing else", async () => {
    const { app, write } = await speaking({ locale: "de" });
    await write("speech.mp3", await fixture("speech.mp3"));
    await write("notes.md", new TextEncoder().encode("# Notes"));
    const offered = async (uris: string[]) =>
      (await app.run(FileActionsFor, { uris })).actions
        .filter(
          (its: { command: string }) => its.command === "org.statewalker.transcripts/transcribe",
        )
        .map((its: { title: string }) => its.title);
    expect(await offered([`${AT}/speech.mp3`])).toEqual(["Transkribieren…"]);
    expect(await offered([`${AT}/notes.md`])).toEqual([]);
  });

  /** What the recording is as a document, once it is heard. */
  const heardAs = (document: (name: string) => Promise<unknown>, name: string) =>
    vi.waitFor(
      async () => {
        const its = await document(name);
        expect(its).not.toBe("recognizing");
        return its as { markdown: string; sections: { title: string; place: object }[] };
      },
      { timeout: 60_000, interval: 200 },
    );

  test("a recording is a document in sections with their times; a copy is known at once, and its text is not made twice", async () => {
    let calls = 0;
    const dies = () => {
      calls++;
      return false;
    };
    const { run, write, read, ended, document, told } = await speaking({ dies });
    const { pcm, wav } = await threeTimes();
    await write("long.wav", wav(pcm));
    expect(await document("long.wav")).toBe("recognizing");
    const its = await heardAs(document, "long.wav");
    expect(its.sections.length).toBeGreaterThan(0);
    expect(its.sections[0]).toMatchObject({ title: "0:00", place: { time: 0 } });
    expect(its.markdown).toMatch(/^## 0:00\n\n/);
    expect(plain(its.markdown).split(ASK)).toHaveLength(4);
    // what reads it as a document is told
    await vi.waitFor(() => expect(told).toEqual(["talks/long.wav"]));

    const heard = calls;
    await write("copy.wav", wav(pcm));
    expect(await document("copy.wav")).toEqual(its);
    const { job } = await run.transcribe({ file: `${AT}/copy.wav`, format: "srt" });
    await ended(job);
    expect(await read("copy.srt")).toContain("-->");
    expect(calls).toBe(heard);
    expect(told).toHaveLength(1);

    // in a language a person chose, it is another text: who reads the document is told
    const again = await run.transcribe({ file: `${AT}/copy.wav`, language: "en", name: "again" });
    await ended(again.job);
    await vi.waitFor(() =>
      expect(told.slice(1).sort()).toEqual(["talks/copy.wav", "talks/long.wav"]),
    );
  }, 120_000);

  test("one a person transcribes is heard before those that wait for the search", async () => {
    const { run, write, ended, document } = await speaking();
    const { pcm, wav } = await threeTimes();
    for (const [n, name] of ["a.wav", "b.wav", "mine.wav"].entries())
      await write(name, wav(pcm.slice(0, (42 + n) * 16_000)));
    for (const name of ["a.wav", "b.wav"]) expect(await document(name)).toBe("recognizing");
    const { job } = await run.transcribe({ file: `${AT}/mine.wav` });
    await ended(job);
    expect(await document("b.wav")).toBe("recognizing");
    // without waiting for the job: it is heard already
    expect(await document("mine.wav")).toMatchObject({ sections: expect.anything() });
    for (const name of ["a.wav", "b.wav"])
      expect(plain((await heardAs(document, name)).markdown)).toContain(ASK);
  }, 120_000);

  test("the player gets the phrases as they are known; asked to hear it now, it is heard and no file is made", async () => {
    const { app, run, write, names, document } = await speaking();
    const { pcm, wav } = await threeTimes();
    await write("long.wav", wav(pcm));
    const file = `${AT}/long.wav`;
    // opening it is enough to have it heard in its turn
    expect(await run.readPhrases({ file })).toMatchObject({ state: "waiting", phrases: [] });
    const { surfaceId } = (await app.run(OpenResource, { uri: file })) as { surfaceId: string };
    const tab = new Subscriber("alice", await app.connect("alice"));
    await tab.until(() => tab.model(surfaceId));
    await tab.act(surfaceId, "hear");
    await heardAs(document, "long.wav");
    const its = await run.readPhrases({ file });
    expect(its).toMatchObject({ state: "heard", share: 1, from: 0 });
    expect(its.phrases.map(({ start }) => Math.round(start / 21))).toEqual(
      expect.arrayContaining([0, 1, 2]),
    );
    const { text } = its;
    const more = await run.readPhrases({ file, known: { text, count: its.phrases.length - 1 } });
    expect(more).toMatchObject({ from: its.phrases.length - 1, phrases: [its.phrases.at(-1)] });
    // of another text, all of them
    expect(await run.readPhrases({ file, known: { text: "other", count: 2 } })).toEqual(its);
    expect(await names()).toEqual(["long.wav"]);
  }, 120_000);

  test("where nothing is heard for the search, a recording waits for a person", async () => {
    const { run, write } = await speaking({ settings: { [`${ID}/${LISTEN}`]: false } });
    await write("speech.mp3", await fixture("speech.mp3"));
    const file = `${AT}/speech.mp3`;
    expect(await run.readPhrases({ file })).toMatchObject({ state: "unheard" });
    await expect(run.readPhrases({ file: `${AT}/none.mp3` })).rejects.toMatchObject({
      code: "not-found",
    });
  });

  test("one whose Worker always ends is given up, until a person has it heard", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let dead = true;
    const { run, write, ended, document } = await speaking({ dies: () => dead });
    await write("speech.mp3", await fixture("speech.mp3"));
    expect(await heardAs(document, "speech.mp3")).toBe("not-on-this-host");
    dead = false;
    const { job } = await run.transcribe({ file: `${AT}/speech.mp3` });
    await ended(job);
    expect(plain((await heardAs(document, "speech.mp3")).markdown)).toContain("what you can do");
  }, 120_000);

  test("what holds no speech, or is turned off, is no document", async () => {
    const quiet = (await threeTimes()).wav(new Float32Array(5 * 16_000));
    const on = await speaking();
    await on.write("quiet.wav", quiet);
    await on.write("text.mp3", new TextEncoder().encode("no sound at all, only some words"));
    expect(await heardAs(on.document, "quiet.wav")).toBe("not-text");
    expect(await heardAs(on.document, "text.mp3")).toBe("not-text");
    const off = await speaking({ settings: { [`${ID}/${LISTEN}`]: false } });
    await off.write("speech.mp3", await fixture("speech.mp3"));
    expect(await off.document("speech.mp3")).toBe("not-text");
  }, 60_000);
});

test("an application without a model says so, and offers nothing", async () => {
  const { app, run, write, document } = await application();
  await write("speech.mp3", new Uint8Array([1, 2, 3]));
  const file = `${AT}/speech.mp3`;
  await expect(run.transcribe({ file })).rejects.toMatchObject({ code: "no-model" });
  // it is played all the same
  expect(await app.run(OpenResource, { uri: file })).toMatchObject({
    surfaceId: expect.stringContaining("speech.mp3"),
  });
  expect(await run.readPhrases({ file })).toMatchObject({ state: "none" });
  expect(await document("speech.mp3")).toBe("not-text");
  const { actions } = await app.run(FileActionsFor, { uris: [file] });
  expect(
    actions.filter((its: { command: string }) =>
      its.command.startsWith("org.statewalker.transcripts"),
    ),
  ).toEqual([]);
});

/** The speech three times in 63 seconds, 10 seconds of silence after each, and a WAV file's maker. */
async function threeTimes() {
  const { wav } = await import("./wav.js");
  const { inMemory } = await import("@statewalker/fragment.ocr/ranges-worker");
  const { open } = await import("../src/containers/index.js");
  const { pieces } = await import("../src/sound.js");
  const pcm = new Float32Array(63 * 16_000);
  for await (const { start, samples } of pieces(
    await open(inMemory(new Uint8Array(await fixture("speech.flac")))),
  ))
    for (const n of [0, 21, 42]) pcm.set(samples, Math.round((start + n) * 16_000));
  return { pcm, end: pcm.length / 16_000, wav };
}
