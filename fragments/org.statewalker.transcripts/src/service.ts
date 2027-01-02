// A service of the owner's choice that hears in place of our own model (way.ts reads which): the pieces
// of sound go there one after the other, each as a small WAV file, and what comes back is checked as
// any outside answer. It gives the same as the Worker with the model (workers.ts `ear`).

import type { Phrase } from "./hearing.js";
import { LANGUAGES } from "./languages.js";
import { LONGEST, RATE } from "./sound.js";

/** What the service speaks. `openai`: `POST <address>/audio/transcriptions`, as OpenAI and many others,
 * on one's own machine too; `cloudflare`: Workers AI. */
export type Kind = "openai" | "cloudflare";
export interface Service {
  kind: Kind;
  /** Where each piece is sent. */
  address: string;
  model: string;
  /** The owner's, given for a call and not kept. */
  key?: string;
}
/** Names what was heard by it, beside the texts of our own models: no colon is in it. */
export const serviceName = ({ address, model }: Service) =>
  `@${new URL(address).host}/${model}`.replaceAll(":", "_");
export const byService = (model: string) => model.startsWith("@");

/** `key`: refused; `locked`: nobody opened the owner's vault; `limit`: too much at once, or paid for no
 * more; `unreachable`: no answer, or one of a failure of its own; `refused`: anything else. */
export type Refusal = "key" | "locked" | "limit" | "unreachable" | "refused";
/** Those that pass by themselves. */
export const PASSING: readonly Refusal[] = ["limit", "unreachable"];
export interface Refused {
  why: Refusal;
  /** Where it was sent; and what was said there. */
  host: string;
  detail?: string;
  /** In how many seconds it may be asked again. */
  after?: number;
}
export class ServiceRefused extends Error {
  constructor(readonly refused: Refused) {
    super(`${refused.host}: ${refused.detail ?? refused.why}`);
  }
}

/** Such an answer says half a minute of speech. */
const MAX_ANSWER = 2 * 1024 * 1024;

/** 32-bit samples from -1 to 1 as a WAV file of 16 bits, which every service reads. */
export function asWav(samples: Uint8Array): Uint8Array<ArrayBuffer> {
  const { buffer, byteLength } = samples.slice();
  const its = new Float32Array(buffer, 0, byteLength / 4);
  const out = new Uint8Array(44 + its.length * 2);
  const view = new DataView(out.buffer);
  const word = (at: number, text: string) => out.set(new TextEncoder().encode(text), at);
  word(0, "RIFF");
  view.setUint32(4, out.length - 8, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, its.length * 2, true);
  for (const [i, v] of its.entries())
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true);
  return out;
}

function base64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 32768)
    text += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(text);
}

const names = new Intl.DisplayNames("en", { type: "language" });
/** A language by its code, or by its English name, as OpenAI gives it. */
export function languageOf(its: unknown): string | undefined {
  const text = typeof its === "string" ? its.trim().toLowerCase() : "";
  const code = text.split("-")[0] as string;
  if (LANGUAGES.includes(code)) return code;
  return text ? LANGUAGES.find((code) => names.of(code)?.toLowerCase() === text) : undefined;
}

/** A text without times as phrases: its sentences, each given its share of the time by its length. */
export function spread(text: string, seconds: number): Phrase[] {
  const sentences = text.match(/[^.!?。！？]+(?:[.!?。！？]+["'”»)]*|$)\s*/gu) ?? [text];
  // "4.5", "e.g." are cut: too short to stand alone
  const whole: string[] = [];
  for (const sentence of sentences) {
    const last = whole.at(-1);
    if (last !== undefined && (last.trim().length < 12 || !/\s$/.test(last)))
      whole[whole.length - 1] = last + sentence;
    else whole.push(sentence);
  }
  const all = whole.reduce((sum, { length }) => sum + length, 0) || 1;
  let at = 0;
  return whole.flatMap((sentence) => {
    const start = (seconds * at) / all;
    at += sentence.length;
    const text = sentence.trim();
    return text ? [{ start, end: (seconds * at) / all, text }] : [];
  });
}

// biome-ignore lint/suspicious/noExplicitAny: an outside service's answer
type Json = any;

const isTime = (its: unknown): its is number => typeof its === "number" && Number.isFinite(its);
const line = (text: unknown, most: number) =>
  typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, most) : "";

/** What the answer says of a piece of `seconds`. */
export function heardIn(answer: Json, seconds: number): { language?: string; phrases: Phrase[] } {
  const language = languageOf(answer?.language ?? answer?.transcription_info?.language);
  const segments: Json[] = Array.isArray(answer?.segments) ? answer.segments : [];
  const within = (time: number) => Math.max(0, Math.min(seconds, time));
  let phrases = segments
    // most likely no speech: a model makes words of noise
    .filter((its) => !(its?.no_speech_prob > 0.6 && its?.avg_logprob < -1))
    .flatMap((its): Phrase[] => {
      const text = line(its?.text, 5000);
      if (!text || !isTime(its.start) || !isTime(its.end)) return [];
      const start = within(its.start);
      return [{ start, end: Math.max(start, within(its.end)), text }];
    })
    .sort((a, b) => a.start - b.start);
  if (!segments.length) phrases = spread(line(answer?.text, 20_000), seconds);
  return { ...(language ? { language } : {}), phrases };
}

/** Services whose model takes no times: they are asked for a text alone from then on. */
const plain = new Set<string>();

/** The service for some pieces, as `ear` is the model. Throws `ServiceRefused`. */
export function serviceEar(service: Service, time: number) {
  const { kind, address, model, key } = service;
  const { host } = new URL(address);
  const name = serviceName(service);
  /** What was said, without the key or a long part of it, and only then cut. */
  const told = (its: unknown) => {
    const text = typeof its === "string" ? its.slice(0, 20_000) : "";
    if (!key) return line(text, 200);
    const least = Math.min(8, key.length);
    let without = "";
    for (let i = 0; i < text.length; ) {
      let end = i + least;
      if (end > text.length || !key.includes(text.slice(i, end))) {
        without += text[i++];
        continue;
      }
      while (end < text.length && key.includes(text.slice(i, end + 1))) end++;
      without += "…";
      i = end;
    }
    return line(without, 200);
  };

  async function send(wav: Uint8Array<ArrayBuffer>, language: string | undefined) {
    const headers: Record<string, string> = {
      accept: "application/json",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    };
    let body: BodyInit;
    if (kind === "cloudflare") {
      headers["content-type"] = "application/json";
      body = JSON.stringify({ audio: base64(wav), ...(language ? { language } : {}) });
    } else {
      body = new FormData();
      body.set("file", new Blob([wav], { type: "audio/wav" }), "piece.wav");
      body.set("model", model);
      body.set("response_format", plain.has(name) ? "json" : "verbose_json");
      if (language) body.set("language", language);
    }
    let status = 0;
    let text = "";
    let after: number | undefined;
    try {
      // a redirect would take the sound elsewhere
      const signal = AbortSignal.timeout(time);
      const res = await fetch(address, {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal,
      });
      status = res.status;
      const wait = Number(res.headers.get("retry-after") ?? Number.NaN);
      if (wait >= 0) after = wait;
      text = await limited(res);
    } catch (e) {
      const detail = told((e as Error)?.message);
      throw new ServiceRefused({ why: "unreachable", host, ...(detail ? { detail } : {}) });
    }
    let answer: Json;
    try {
      answer = JSON.parse(text);
    } catch {
      // told by the status
    }
    return { status, answer, after };
  }

  return {
    /** Another may be heard meanwhile: this host's processor has nothing to do. */
    ends: true,
    async hear(samples: Uint8Array, language: string | undefined) {
      const seconds = Math.min(LONGEST, samples.length / 4 / RATE);
      const wav = asWav(samples);
      let { status, answer, after } = await send(wav, language);
      if (status === 400 && kind === "openai" && !plain.has(name)) {
        // OpenAI's newer models give no times
        plain.add(name);
        const again = await send(wav, language);
        if (again.status === 200) ({ status, answer, after } = again);
        else plain.delete(name);
      }
      if (status === 200 && answer && typeof answer === "object") {
        const its = kind === "cloudflare" ? (answer.result ?? answer) : answer;
        return heardIn(its, seconds);
      }
      const said = answer?.error?.message ?? answer?.errors?.[0]?.message ?? answer?.error;
      const why: Refusal =
        status === 401 || status === 403
          ? "key"
          : status === 429 || status === 402
            ? "limit"
            : status >= 500 || status === 408
              ? "unreachable"
              : "refused";
      const moved = status === 0 || (status >= 300 && status < 400);
      const detail = told(said) || (moved ? "it leads to another address" : `HTTP ${status}`);
      throw new ServiceRefused({
        why,
        host,
        detail,
        ...(after === undefined ? {} : { after: Math.min(after, 3600) }),
      });
    },
    close() {},
  };
}

async function limited(res: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  for (;;) {
    const { done, value } = (await reader?.read()) ?? { done: true };
    if (done || !value) break;
    size += value.length;
    if (size > MAX_ANSWER) {
      await reader?.cancel();
      throw new Error("its answer is too long");
    }
    parts.push(value);
  }
  return new Blob(parts as BlobPart[]).text();
}
