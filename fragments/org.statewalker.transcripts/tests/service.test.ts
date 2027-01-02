// A speech service outside, in place of our own model: a stand-in on this machine answers as OpenAI and
// as Workers AI do. What is sent, where the key goes, what a refusal says, and that a long recording
// goes on from where it was.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { SetSetting, ShowSettings, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ID, SERVICE, SERVICE_KEY_TYPE, SERVICE_SETTINGS } from "../src/api.js";
import { asWav, heardIn, languageOf, serviceEar, spread } from "../src/service.js";
import { AT, application } from "./application.js";
import { wav } from "./wav.js";

const KEY = "speech-key-91c4";
const PASSWORD = "correct horse";

interface Asked {
  url: string;
  key: string | undefined;
  fields: Record<string, string>;
  /** The sound, in seconds. */
  seconds: number;
}
type Answer = { status?: number; headers?: Record<string, string>; body?: unknown };
let asked: Asked[] = [];
let answer: (its: Asked) => Answer;
let base = "";
let close: () => void = () => {};

/** What OpenAI's whisper-1 says of a piece. */
const spoken = ({ seconds }: Asked): Answer => ({
  body: {
    task: "transcribe",
    language: "english",
    text: `Piece ${asked.length}. It is over.`,
    segments: [
      {
        start: 0.5,
        end: 2,
        text: ` Piece ${asked.length}.`,
        avg_logprob: -0.2,
        no_speech_prob: 0.01,
      },
      { start: 2, end: seconds + 9, text: " It is over.", avg_logprob: -0.2, no_speech_prob: 0.01 },
      { start: 3, end: 4, text: " Thanks for watching!", avg_logprob: -1.5, no_speech_prob: 0.9 },
    ],
  },
});

beforeEach(async () => {
  asked = [];
  answer = spoken;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const type = String(req.headers["content-type"]);
    const fields: Record<string, string> = {};
    let sound = new Uint8Array();
    if (type.startsWith("multipart/")) {
      const form = await new Response(Buffer.concat(chunks), {
        headers: { "content-type": type },
      }).formData();
      for (const [name, its] of form)
        if (typeof its === "string") fields[name] = its;
        else sound = new Uint8Array(await its.arrayBuffer());
    }
    const its = {
      url: String(req.url),
      key: req.headers.authorization,
      fields,
      seconds: (sound.length - 44) / 32_000,
    };
    asked.push(its);
    const { status = 200, headers = {}, body } = answer(its);
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body ?? {}));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
afterEach(() => {
  close();
  vi.restoreAllMocks();
});

const SILENCE = new Uint8Array(4 * 16_000 * 10);
const openai = (more = {}) =>
  serviceEar(
    { kind: "openai", address: `${base}/v1/audio/transcriptions`, model: "m", ...more },
    5000,
  );

test("a piece is sent as a small WAV file, and the answer is checked", async () => {
  const heard = await openai({ key: KEY }).hear(SILENCE, "de");
  expect(asked).toEqual([
    {
      url: "/v1/audio/transcriptions",
      key: `Bearer ${KEY}`,
      fields: { model: "m", response_format: "verbose_json", language: "de" },
      seconds: 10,
    },
  ]);
  // words made of noise are left out, and no time is after the piece
  expect(heard).toEqual({
    language: "en",
    phrases: [
      { start: 0.5, end: 2, text: "Piece 1." },
      { start: 2, end: 10, text: "It is over." },
    ],
  });
  const bytes = asWav(new Uint8Array(new Float32Array([0, 1, -1, 2]).buffer));
  expect([...new Int16Array(bytes.slice(44).buffer)]).toEqual([0, 32767, -32767, 32767]);
});

test("a model that gives no times is asked for the text alone, its sentences spread over the piece", async () => {
  answer = ({ fields }) =>
    fields.response_format === "verbose_json"
      ? {
          status: 400,
          body: { error: { message: "response_format 'verbose_json' is not compatible" } },
        }
      : { body: { text: "The roof costs 4.500 euros. We repair it in April." } };
  const its = openai({ model: "gpt-4o-transcribe" });
  const { phrases } = await its.hear(SILENCE, undefined);
  expect(phrases.map(({ text }) => text)).toEqual([
    "The roof costs 4.500 euros.",
    "We repair it in April.",
  ]);
  expect(phrases[0]?.start).toBe(0);
  expect(phrases[1]?.end).toBeCloseTo(10);
  await its.hear(SILENCE, undefined);
  // it is known from then on
  expect(asked.map(({ fields }) => fields.response_format)).toEqual([
    "verbose_json",
    "json",
    "json",
  ]);
});

test("Workers AI gets the sound in JSON and answers in its own way", async () => {
  let sent: { url: string; init: RequestInit } | undefined;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    sent = { url: String(url), init: init as RequestInit };
    return Response.json({
      success: true,
      result: {
        text: "Guten Tag",
        transcription_info: { language: "de" },
        segments: [{ start: 0, end: 1.5, text: "Guten Tag" }],
      },
    });
  });
  const address = "https://api.cloudflare.com/client/v4/accounts/a1/ai/run/@cf/openai/whisper";
  const its = serviceEar(
    { kind: "cloudflare", address, model: "@cf/openai/whisper", key: KEY },
    5000,
  );
  expect(await its.hear(SILENCE, "de")).toEqual({
    language: "de",
    phrases: [{ start: 0, end: 1.5, text: "Guten Tag" }],
  });
  expect(sent?.url).toBe(address);
  const { audio, language } = JSON.parse(String(sent?.init.body));
  expect(language).toBe("de");
  expect(atob(audio).slice(0, 4)).toBe("RIFF");
});

test.each([
  [
    { status: 401, body: { error: { message: `Incorrect API key: ${KEY}` } } },
    { why: "key", detail: "Incorrect API key: …" },
  ],
  [
    { status: 429, headers: { "retry-after": "7" }, body: {} },
    { why: "limit", detail: "HTTP 429", after: 7 },
  ],
  [{ status: 503 }, { why: "unreachable", detail: "HTTP 503" }],
  [
    { status: 302, headers: { location: "http://elsewhere.test/" } },
    { why: "refused", detail: "it leads to another address" },
  ],
  [
    { status: 404, body: { error: { message: "no such model" } } },
    { why: "refused", detail: "no such model" },
  ],
])("a refusal is told, without the key: %j", async (its, refused) => {
  answer = () => its;
  await expect(openai({ key: KEY }).hear(SILENCE, undefined)).rejects.toMatchObject({
    refused: { host: new URL(base).host, ...refused },
  });
  expect(asked).toHaveLength(1);
});

test.each([
  // as a service repeats the start of it, and as it is told when it is no header
  [`sk-proj-${"a1B2c3D4".repeat(32)}`, (key: string) => `Incorrect key: ${key.slice(0, 180)}`],
  [
    `sk-${"a1B2c3D4".repeat(9)}`,
    (key: string) => `bad key=${key.slice(0, 60)}... (x${key.slice(9)})`,
  ],
  ["short", (key: string) => `no ${key}`],
  ["sk-live-first second-half-1234", (key: string) => `"Bearer ${key}" is an invalid header value`],
  ["sk-live-first1234", (key: string) => `${" ".repeat(150)}${"no ".repeat(60)}${key}`],
])("no part of a key is told, however it is repeated", async (key, message) => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    throw new Error(message(key));
  });
  const e = await openai({ key })
    .hear(SILENCE, undefined)
    .catch((e) => e);
  expect(e.refused.why).toBe("unreachable");
  for (const part of key.split(" "))
    expect(JSON.stringify(e.refused)).not.toContain(part.slice(0, 12));
});

test("one that isn't there is told too; languages and texts in odd forms", async () => {
  close();
  const its = serviceEar({ kind: "openai", address: "http://127.0.0.1:9/x", model: "m" }, 5000);
  await expect(its.hear(SILENCE, undefined)).rejects.toMatchObject({
    refused: { why: "unreachable" },
  });
  expect(["German", "de-CH", "ru", "klingon", 5, ""].map(languageOf)).toEqual([
    "de",
    "de",
    "ru",
    undefined,
    undefined,
    undefined,
  ]);
  expect(spread("", 10)).toEqual([]);
  expect(heardIn({ segments: [{ start: "0", end: 1, text: "x" }, null] }, 10).phrases).toEqual([]);
  expect(heardIn(null, 10).phrases).toEqual([]);
});

// ---- in an application, which ships no model ----

async function withService(more: Record<string, unknown> = {}) {
  const its = await application();
  const { app } = its;
  const set = async (values: Record<string, unknown>, scope: "user" | "workspace" = "user") => {
    for (const [key, value] of Object.entries(values))
      await app.run(SetSetting, { key: `${ID}/${key}`, value, scope });
  };
  await set({ [SERVICE.kind]: "openai", [SERVICE.address]: `${base}/v1/`, ...more });
  /** The owner's page, which opens her vault. */
  const openVault = async () => {
    await app.host.api("profile", "alice", "vaultCreate", (await createVault(PASSWORD)).header);
    servePageFiles(
      app.host.connect(app.runtime, "storage") as never,
      async () => {
        throw new Error("no storages here");
      },
      vaultAgent(async () => PASSWORD),
    );
  };
  return { ...its, set, openVault };
}
/** Two minutes of a tone: four pieces at least. */
const tone = () =>
  wav(Float32Array.from({ length: 120 * 16_000 }, (_, i) => 0.3 * Math.sin(i / 20)));
const talk = `${AT}/talk.wav`;

test("a recording is heard by the service in pieces, with the owner's key, and goes on after a limit", async () => {
  const logged = vi.spyOn(console, "warn");
  const { app, run, write, read, ended, openVault } = await withService();
  await openVault();
  // a break of lines that was pasted with it is no part of it
  expect(await run.setServiceKey({ key: `${KEY.slice(0, 8)}\n ${KEY.slice(8)}\n` })).toEqual({
    ok: true,
  });
  await write("talk.wav", tone());
  answer = (its) =>
    asked.length === 3 ? { status: 429, headers: { "retry-after": "0" }, body: {} } : spoken(its);
  const { job } = await run.transcribe({ file: talk });
  const its = await ended(job);
  expect(its).toMatchObject({ output: { uri: `${AT}/talk.md` } });
  expect(await read("talk.md")).toMatch(/\*\*0:00\*\* Piece 1\. It is over\./);
  // the third piece once more, and no other
  const all = asked.reduce((sum, { seconds }) => sum + seconds, 0);
  expect(all - (asked[2]?.seconds ?? 0)).toBeCloseTo(120, 0);
  expect(asked[2]?.seconds).toBe(asked[3]?.seconds);
  // the first words tell the language of all
  expect(asked.map(({ fields }) => fields.language)).toEqual([
    undefined,
    ...asked.slice(1).map(() => "en"),
  ]);
  expect(new Set(asked.map(({ key }) => key))).toEqual(new Set([`Bearer ${KEY}`]));
  // the key is in no job, no row of the settings and no log
  const tab = new Subscriber("alice", await app.connect("alice"));
  await app.run(ShowSettings, { group: SERVICE_SETTINGS });
  await tab.until(() => tab.model(SERVICE_KEY_TYPE)?.state);
  const { host } = new URL(base);
  expect(tab.model(SERVICE_KEY_TYPE)).toMatchObject({
    where: `What somebody transcribes is sent to ${host}.`,
    state: "Its key is in your vault.",
  });
  const shown = JSON.stringify([its, tab.surfaces().map((id) => tab.model(id)), logged.mock.calls]);
  expect(shown).not.toContain(KEY);
  // known now: subtitles are made without the service
  const before = asked.length;
  await ended((await run.transcribe({ file: talk, format: "srt" })).job);
  expect(asked).toHaveLength(before);
}, 60_000);

test("a vault that no page opens is told, and nothing is sent", async () => {
  const { app, run, write, ended, openVault } = await withService();
  await openVault();
  await run.setServiceKey({ key: KEY });
  await write("talk.wav", tone());
  app.sleep();
  const { job } = await run.transcribe({ file: talk });
  expect(await ended(job)).toMatchObject({ output: { refused: "locked" } });
  expect(asked).toEqual([]);
}, 60_000);

test("a key goes to the service it was given for, and to no other", async () => {
  const { app, run, write, ended, openVault, set } = await withService({
    [SERVICE.address]: "https://speech.test/v1",
  });
  await openVault();
  await run.setServiceKey({ key: KEY });
  await set({ [SERVICE.address]: `${base}/v1` });
  await write("talk.wav", tone());
  await ended((await run.transcribe({ file: talk })).job);
  expect(asked.length).toBeGreaterThan(3);
  expect(new Set(asked.map(({ key }) => key))).toEqual(new Set([undefined]));
  const tab = new Subscriber("alice", await app.connect("alice"));
  await app.run(ShowSettings, { group: SERVICE_SETTINGS });
  await tab.until(() => tab.model(SERVICE_KEY_TYPE)?.state);
  expect(tab.model(SERVICE_KEY_TYPE)?.state).toContain("is for speech.test");
  // none without a service
  await set({ [SERVICE.kind]: "" });
  expect(await run.setServiceKey({ key: KEY })).toEqual({ ok: false });
}, 60_000);

test("one that a person has heard is a document from then on; what was given up half-way is not at work", async () => {
  const { run, write, ended, document, told } = await withService();
  await write("talk.wav", tone());
  expect(await document("talk.wav")).toBe("not-text");
  answer = (its) => (asked.length > 2 ? { status: 403 } : spoken(its));
  await ended((await run.transcribe({ file: talk })).job);
  const half = await run.readPhrases({ file: talk });
  expect(half).toMatchObject({ state: "unheard", share: expect.closeTo(0.4, 0) });
  expect(half.phrases.length).toBeGreaterThan(0);
  expect(told).toEqual([]);
  answer = spoken;
  await ended((await run.transcribe({ file: talk, name: "again" })).job);
  // the search, which was told that it is no text, reads it again
  await vi.waitFor(() => expect(told).toEqual(["talks/talk.wav"]), { timeout: 10_000 });
  expect(await document("talk.wav")).toMatchObject({ sections: expect.anything() });
}, 60_000);

test("a refused key ends the job and is told; what is asked again goes on", async () => {
  const { app, run, write, names, ended, openVault } = await withService();
  await write("talk.wav", tone());
  const tab = new Subscriber("alice", await app.connect("alice"));
  await app.run(ShowWorkbench);
  const told = () => JSON.stringify(tab.surfaces().map((id) => tab.model(id)));
  answer = () => ({ status: 401, body: { error: { message: "Incorrect API key" } } });
  const { job } = await run.transcribe({ file: talk });
  expect(await ended(job)).toMatchObject({ status: "complete", output: { refused: "key" } });
  await tab.until(() => told().includes("refuses the key (Incorrect API key)"));
  expect(asked).toHaveLength(1);
  // the same recording once it is taken
  answer = spoken;
  await openVault();
  await run.setServiceKey({ key: KEY });
  await ended((await run.transcribe({ file: talk })).job);
  expect(await names()).toEqual(["talk.md", "talk.wav"]);
  expect(await run.forgetServiceKey({ confirm: false })).toEqual({ ok: true });
}, 60_000);

test("nothing is sent for the search unless the owner says so; then all is, and is read", async () => {
  const { run, write, document, set } = await withService();
  await write("talk.wav", tone());
  expect(await document("talk.wav")).toBe("not-text");
  const { host } = new URL(base);
  expect(await run.readPhrases({ file: talk })).toMatchObject({ state: "unheard", to: host });
  expect(asked).toEqual([]);
  await set({ [SERVICE.search]: true });
  expect(await document("talk.wav")).toBe("recognizing");
  await vi.waitFor(
    async () => expect(await document("talk.wav")).toMatchObject({ sections: expect.anything() }),
    {
      timeout: 30_000,
      interval: 200,
    },
  );
  expect(asked.length).toBeGreaterThan(3);
}, 60_000);

test("only the owner's own settings say where recordings go", async () => {
  const { run, write, set } = await withService({ [SERVICE.kind]: "" });
  await write("talk.wav", tone());
  // what an editor of the workspace writes is not asked
  await set({ [SERVICE.kind]: "openai" }, "workspace").catch(() => undefined);
  await expect(run.transcribe({ file: talk })).rejects.toMatchObject({ code: "no-model" });
  await set({ [SERVICE.kind]: "openai", [SERVICE.address]: "file:///etc" });
  await expect(run.transcribe({ file: talk })).rejects.toMatchObject({ code: "no-model" });
  await set({ [SERVICE.kind]: "cloudflare", [SERVICE.account]: "a/../b" });
  await expect(run.transcribe({ file: talk })).rejects.toMatchObject({ code: "no-model" });
  expect(asked).toEqual([]);
});
