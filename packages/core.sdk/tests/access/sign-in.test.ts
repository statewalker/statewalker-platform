import { generatePersonKey } from "@statewalker/httpeers-person";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, it } from "vitest";
import { inviteIn, inviteLink, proofOf, provedBy } from "../../src/access/sign-in.js";
import {
  hex,
  issueChallenge,
  issueInvite,
  issueToken,
  readChallenge,
  readInvite,
  verifyToken,
} from "../../src/access/tokens.js";

const pair = () => {
  const keys = generateKeypair();
  return { secret: hex(keys.secretKey), publicKey: hex(keys.publicKey) };
};
const host = pair();
const person = await generatePersonKey();

const subject = (challenge = issueChallenge(host.secret)) => ({
  purpose: "sign-in" as const,
  host: "app.example",
  subject: "alice",
  challenge,
});

it("a proof is of one person, purpose, host, name and challenge", async () => {
  const what = subject();
  const signature = await proofOf(person, what);
  expect(await provedBy(person.id, signature, what)).toBe(true);
  for (const [id, given, asked] of [
    [person.id, signature, { ...what, purpose: "enroll" }],
    [person.id, signature, { ...what, host: "other.example" }],
    [person.id, signature, { ...what, subject: "bob" }],
    [person.id, signature, subject()],
    [(await generatePersonKey()).id, signature, what],
    ["junk", signature, what],
    [person.id, "%", what],
    [person.id, "", what],
  ] as const)
    expect(await provedBy(id, given, asked)).toBe(false);
});

it("refuses a challenge that ended or that another host made", () => {
  const now = Date.now();
  const fresh = issueChallenge(host.secret, now);
  expect(readChallenge(fresh, host.publicKey, now).id).toMatch(/^[0-9a-f-]{36}$/);
  expect(() => readChallenge(fresh, host.publicKey, now + 60_000)).toThrow("expired");
  for (const other of [
    issueChallenge(pair().secret),
    issueInvite(host.secret, "alice"),
    issueToken(host.secret, "alice"),
    "junk",
  ])
    expect(() => readChallenge(other, host.publicKey)).toThrow("Not a challenge");
});

it("an invite gives one name for a time, and is no session token", () => {
  const now = 1_800_000_000_000;
  const invite = issueInvite(host.secret, "alice", { now, ttl: 60_000 });
  expect(readInvite(invite, host.publicKey, now)).toMatchObject({
    name: "alice",
    recover: false,
    expires: now + 60_000,
  });
  expect(() => readInvite(invite, host.publicKey, now + 60_000)).toThrow("expired");
  expect(() => readInvite(invite, pair().publicKey, now)).toThrow("Not an invite");
  expect(() => readInvite(issueToken(host.secret, "alice"), host.publicKey)).toThrow(
    "Not an invite",
  );
  expect(() => verifyToken(invite, host.publicKey)).toThrow("without a user");
  expect(() => verifyToken(issueChallenge(host.secret), host.publicKey)).toThrow("without a user");
  expect(() => issueInvite(host.secret, "Not a name")).toThrow("is not a name");
});

it("a link carries the invite after its #, and only a whole one is read", () => {
  const invite = issueInvite(host.secret, "alice", { recover: true });
  const link = inviteLink("https://app.example/?theme=dark", "alice", invite);
  expect(new URL(link).search).toBe("?theme=dark");
  expect(inviteIn(link)).toEqual({ name: "alice", invite });
  expect(inviteIn(new URL(link).hash)).toEqual({ name: "alice", invite });
  expect(readInvite(inviteIn(link)?.invite ?? "", host.publicKey).recover).toBe(true);
  for (const text of ["", "https://app.example/", "#invite=alice", "#invite=.x", "alice"])
    expect(inviteIn(text)).toBeUndefined();
});
