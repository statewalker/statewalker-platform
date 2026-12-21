// A tool call's questions as input requests (ADR agent-and-ui-protocols, decision 9;
// statewalker/statewalker-root#921): MCP 2026-07-28's multi-round-trip requests. The runtime keeps
// nothing between the rounds. A call whose caller answers in band runs with `ask`; a question it
// has no answer for ends the run with the questions asked and a state. The caller asks its person
// and calls again with the answers and the state; the run starts over, and the questions answered
// so far are answered from them.
//
// The state is the only memory, and it passes through the client, so it is sealed (HMAC-SHA-256
// under a key the runtime keeps) and bound to what it was made for: the caller's user and agent,
// the tool and a digest of its arguments, and a short life. It carries the answers so far, and the
// keys of the questions it asked, so an answer counts only for a question the runtime asked: an
// answer sent unasked (an approval sent before it was asked) is ignored. A question's key holds a
// digest of its text, so an answer goes to the question it was given for. A state is used once: it
// carries a random nonce the runtime records as spent when a round opens it, so one approval runs
// its write once, and a retry sent again is refused (the spec's "consumed at most once").

import type { Question, QuestionAnswer } from "@statewalker/core.kernel";

/** What a caller that answers in band passes with a tool call: the answers to the questions of the
 * last round (by their keys) and that round's state; nothing on the first round. */
export interface ToolInput {
  answers?: Record<string, QuestionAnswer>;
  state?: string;
}

/** A tool call's outcome: its result, or the questions to answer before it is called again with
 * `state` (`ToolInput`). */
/** A tool call's reply: its result (`wrapped` when its `outputSchema` wraps a non-object result
 * as `{ result }`), or the questions it waits on. */
export type ToolReply =
  | { result: unknown; wrapped?: true }
  | { asks: Record<string, Question>; state: string };

/** How long a state is good for: a person answers within it, or the call starts again. */
export const STATE_LIFE_MS = 10 * 60 * 1000;

/** What a state is bound to. */
export interface StateBinding {
  user: string;
  agent?: string;
  /** The tool's name and a digest of its arguments (`callDigest`). */
  call: string;
}

interface StatePayload extends StateBinding {
  /** The answers so far, by question key. */
  answers: Record<string, QuestionAnswer>;
  /** The keys of the questions the last round asked: the only ones answered next. */
  asked: string[];
  /** Expiry, epoch milliseconds. */
  until: number;
  /** Random, recorded as spent when a round uses the state. */
  nonce: string;
}

/** A state opened: the answers its round may use, and what marks it spent. */
export interface OpenedState {
  answers: Record<string, QuestionAnswer>;
  /** The state's nonce and its expiry; none on a first round. */
  spend?: { nonce: string; until: number };
}

/** A state that fails its seal, its binding or its life. */
export class StateRefused extends Error {}

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (text: string) => {
  const s = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** JSON with its object keys sorted: the same value, the same text. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value ?? null);
}

const sha256 = async (text: string) =>
  b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text))));

/** The tool and its arguments, as a state binds them. */
export const callDigest = async (tool: string, args: unknown) =>
  `${tool}:${await sha256(stableJson(args ?? {}))}`;

/** A question's key: its place in the run and a digest of its text (FNV-1a, enough to tell
 * questions apart; the seal, not this, protects the answers). */
export function questionKey(n: number, q: Question): string {
  let h = 0x811c9dc5;
  for (const ch of stableJson(q)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `q${n}-${h.toString(36)}`;
}

/** A new HMAC key, as stored (hex). */
export function newStateKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

const hmacKey = (hex: string) =>
  crypto.subtle.importKey(
    "raw",
    Uint8Array.from(hex.match(/../g) ?? [], (h) => Number.parseInt(h, 16)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );

/** The state of a round: the answers so far and the questions just asked, sealed. */
export async function sealState(
  keyHex: string,
  binding: StateBinding,
  answers: Record<string, QuestionAnswer>,
  asked: string[],
): Promise<string> {
  const payload: StatePayload = {
    user: binding.user,
    ...(binding.agent !== undefined ? { agent: binding.agent } : {}),
    call: binding.call,
    answers,
    asked,
    until: Date.now() + STATE_LIFE_MS,
    nonce: b64url(crypto.getRandomValues(new Uint8Array(16))),
  };
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(keyHex), enc.encode(body));
  return `${body}.${b64url(new Uint8Array(mac))}`;
}

/** The answers a round may use: those the state carries, and the new answers to the questions it
 * asked (no other). Throws `StateRefused` for a state that is not this runtime's, not for this
 * caller and call, or past its life. */
export async function openState(
  keyHex: string,
  binding: StateBinding,
  input: { answers?: unknown; state?: unknown },
): Promise<OpenedState> {
  if (input.state === undefined) return { answers: {} };
  const [body, mac, extra] = typeof input.state === "string" ? input.state.split(".") : [];
  if (!body || !mac || extra !== undefined)
    throw new StateRefused("The request state is not valid");
  let payload: StatePayload;
  try {
    const ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(keyHex),
      fromB64url(mac),
      enc.encode(body),
    );
    if (!ok) throw new Error();
    payload = JSON.parse(new TextDecoder().decode(fromB64url(body))) as StatePayload;
  } catch {
    throw new StateRefused("The request state is not valid");
  }
  if (
    payload.user !== binding.user ||
    payload.agent !== binding.agent ||
    payload.call !== binding.call
  )
    throw new StateRefused("The request state is for another call");
  if (!(Date.now() <= payload.until))
    throw new StateRefused("The request state expired: call the tool again");
  if (typeof payload.nonce !== "string" || !payload.nonce)
    throw new StateRefused("The request state is not valid");
  const answers = { ...payload.answers };
  const given = input.answers;
  if (given !== undefined && (typeof given !== "object" || given === null || Array.isArray(given)))
    throw new StateRefused("The answers are not valid");
  for (const key of payload.asked) {
    const a = (given as Record<string, unknown> | undefined)?.[key];
    if (a === undefined) continue;
    answers[key] = asAnswer(a);
  }
  return { answers, spend: { nonce: payload.nonce, until: payload.until } };
}

/** An answer as the runtime takes it: accepted with string values, or declined. */
function asAnswer(a: unknown): QuestionAnswer {
  if (!a || typeof a !== "object") throw new StateRefused("An answer is not valid");
  const { accepted, values } = a as { accepted?: unknown; values?: unknown };
  if (accepted !== true) return { accepted: false };
  const out: Record<string, string> = {};
  if (values && typeof values === "object")
    for (const [k, v] of Object.entries(values as Record<string, unknown>))
      if (v !== undefined && v !== null)
        out[k] = Array.isArray(v) ? v.map(String).join(", ") : String(v);
  return { accepted: true, values: out };
}
