// Recordings transcribed in an application, each run as the job a person starts. The smallest model
// hears them (setup.ts); inside workerd the tests have no shipped files, and the kitchen sink does it.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { FileActionsFor } from "@statewalker/system.files/api";
import { describe, expect, test } from "vitest";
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
});

test("an application without a model says so, and offers nothing", async () => {
  const { app, run, write } = await application();
  await write("speech.mp3", new Uint8Array([1, 2, 3]));
  const file = `${AT}/speech.mp3`;
  await expect(run.transcribe({ file })).rejects.toMatchObject({ code: "no-model" });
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
