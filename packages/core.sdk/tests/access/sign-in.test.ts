import { generatePersonKey } from "@statewalker/httpeers-person";
import { Biscuit, generateKeypair } from "@statewalker/webrun-biscuit";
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

it("an invite that gives a name to somebody else says so, and replaces its keys too", () => {
  const read = (options = {}) =>
    readInvite(issueInvite(host.secret, "alice", options), host.publicKey);
  expect(read({ reassign: true })).toMatchObject({ recover: true, reassign: true });
  expect(read({ recover: true })).toMatchObject({ recover: true, reassign: false });
  expect(read()).toMatchObject({ recover: false, reassign: false });
});

it("a block somebody added to a token is not run to read what the host said", () => {
  const keys = generateKeypair();
  const [secret, key] = [hex(keys.secretKey), hex(keys.publicKey)];
  // a false claim, and a check that would take minutes
  const added = `challenge("mine", 2100-01-01T00:00:00Z); user("eve"); expires(2100-01-01T00:00:00Z);
    check if ["x"].any($x -> "${"a".repeat(40)}!".matches("^(a|a)*$"));`;
  const more = (token: string) => Biscuit.fromBase64(token).attenuate(added).toBase64();
  const [challenge, session] = [issueChallenge(secret), issueToken(secret, "ann")];
  const before = performance.now();
  expect(readChallenge(more(challenge), key)).toEqual(readChallenge(challenge, key));
  expect(() => verifyToken(more(challenge), key)).toThrow("A token without a user");
  expect(() => verifyToken(more(session), key)).toThrow("narrowed by a regular expression");
  expect(performance.now() - before).toBeLessThan(5000);

  const invite = issueInvite(secret, "ann", { runtime: "bob/notes" });
  expect(readInvite(invite, key).runtime).toBe("bob/notes");
  let long = Biscuit.fromBase64(invite);
  while (long.toBase64().length <= 4096) long = long.attenuate("check if true;");
  expect(() => readInvite(long.toBase64(), key)).toThrow("Not an invite to this host");
});
