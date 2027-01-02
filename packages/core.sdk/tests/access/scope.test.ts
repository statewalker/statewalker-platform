// An agent held to chosen files (statewalker/statewalker-platform#388): its token says which, and it
// reaches no other, whatever the rules give and whatever is added to the token later.

import { generateKeypair } from "@statewalker/webrun-biscuit";
import { describe, expect, test } from "vitest";
import {
  type Access,
  agentOf,
  heldToPart,
  mayConnect,
  notHeldToPart,
  type PathRule,
  pathAccess,
  sameAgent,
  sameAgentAs,
  WITHOUT_COLLECTIONS,
} from "../../src/access/index.js";
import {
  asAgent,
  attenuate,
  authorize,
  authorizeProfileWrite,
  hex,
  issueToken,
  onlyReading,
  verifyToken,
  withConnections,
  withinFiles,
} from "../../src/access/tokens.js";

const root = generateKeypair();
const SECRET = hex(root.secretKey);
const PUBLIC = hex(root.publicKey);
const alice = issueToken(SECRET, "alice");

/** What the token's agent may do where. */
const reach = (token: string, rules: PathRule[] = []) => {
  const { agent } = verifyToken(token, PUBLIC);
  const access = pathAccess(rules, { user: "alice", level: "write", ...(agent ? { agent } : {}) });
  return (path: string): Access => access(`resource://${path}`);
};

describe("an agent held to files", () => {
  test("reaches the chosen ones as its user does, lists the way to them, and nothing else", () => {
    const at = reach(asAgent(withinFiles(alice, ["notes/guide", "notes/*.md"]), "assistant"));
    expect(at("notes/guide/a/b.pdf")).toBe("write");
    expect(at("notes/guide")).toBe("write");
    expect(at("notes/readme.md")).toBe("write");
    expect(at("notes")).toBe("read");
    expect(at("notes/readme.txt")).toBe("hidden");
    expect(at("notes/other")).toBe("hidden");
    expect(at("notes/guides/a.md")).toBe("hidden");
    expect(at("work")).toBe("hidden");
    // however the address is written
    expect(at("notes/guide/../other/x.md")).toBe("hidden");
    expect(at("notes/%67uide/a.md")).toBe("write");
  });

  test("what is left out is hidden, its folder too", () => {
    const at = reach(withinFiles(alice, ["notes/**/*.md", "!notes/private", "!notes/guide/b.md"]));
    expect(at("notes/guide/a.md")).toBe("write");
    expect(at("notes/guide")).toBe("read");
    expect(at("notes/guide/b.md")).toBe("hidden");
    expect(at("notes/private")).toBe("hidden");
    expect(at("notes/private/a.md")).toBe("hidden");
  });

  test("a folder left out by a mask holds no file for it either", () => {
    const at = reach(withinFiles(alice, ["notes", "!notes/draft*", "!notes/**/old?"]));
    expect(at("notes/a.md")).toBe("write");
    for (const path of ["drafts", "drafts/c.md", "drafts/deep/c.md", "guide/old1/x.md"])
      expect(at(`notes/${path}`), path).toBe("hidden");
  });

  test("a long path left out is; a mask too long to be read leaves out everything", () => {
    const long = `notes/${"folder/".repeat(90)}a.md`;
    expect(reach(withinFiles(alice, ["notes", `!${long}`]))(long)).toBe("hidden");
    expect(reach(withinFiles(alice, [long]))(long)).toBe("write");
    const unread = reach(withinFiles(alice, ["notes", `!notes/${"a".repeat(600)}*`]));
    expect(unread("notes/a.md")).toBe("hidden");
  });

  test("the rules hold on: nobody gets more by choosing", () => {
    const rules: PathRule[] = [
      { path: "resource://notes/guide/secret", mode: "hidden" },
      { path: "resource://notes/guide/law", mode: "read", agent: true },
    ];
    const at = reach(withinFiles(alice, ["notes/guide"]), rules);
    expect(at("notes/guide/secret/a.md")).toBe("hidden");
    expect(at("notes/guide/law/a.md")).toBe("read");
    expect(at("notes/guide/a.md")).toBe("write");
  });

  test("a second choice only narrows; so does one that says nothing readable", () => {
    const held = withinFiles(alice, ["notes/guide"]);
    const both = reach(withinFiles(held, ["notes/*/a.md", "work"]));
    expect(both("notes/guide/a.md")).toBe("write");
    expect(both("notes/guide/b.md")).toBe("hidden");
    expect(both("notes/other/a.md")).toBe("hidden");
    expect(both("work/a.md")).toBe("hidden");
    for (const more of ['only("[]");', 'only("no list");', "only(1);", 'only("[\\"work\\"]", 2);'])
      expect(reach(attenuate(held, more))("notes/guide/a.md"), more).toBe("hidden");
    expect(reach(withinFiles(alice, []))("notes")).toBe("hidden");
  });

  test("it is an agent's token before it is given a name, and keeps the name it has", () => {
    const nameOf = (token: string) => agentOf(verifyToken(token, PUBLIC).agent ?? "").name;
    const held = withinFiles(alice, ["notes"]);
    expect(nameOf(held)).toBe("agent");
    expect(nameOf(asAgent(held, "assistant"))).toBe("assistant");
    expect(nameOf(withinFiles(asAgent(alice, "assistant"), ["notes"]))).toBe("assistant");
    expect(agentOf("assistant")).toEqual({ name: "assistant", within: [] });
  });

  test("whether it is held to a part of a folder only", () => {
    const part = (token: string, uri = "resource://notes/roof") =>
      heldToPart(verifyToken(token, PUBLIC).agent, uri);
    expect(part(alice)).toBe(false);
    expect(part(asAgent(alice, "assistant"))).toBe(false);
    for (const whole of [["notes"], ["notes/roof"], ["notes/r*/**"], ["notes", "!notes/other"]])
      expect(part(withinFiles(alice, whole)), whole.join()).toBe(false);
    for (const some of [
      [],
      ["notes/roof/docs"],
      ["notes/roof/*"],
      ["notes/roof/**/*.md"],
      ["notes/roof", "!notes/roof/secret/pin.md"],
      ["notes", "!**/*.key"],
      ["notes", "!notes/roof"],
    ])
      expect(part(withinFiles(alice, some)), some.join()).toBe(true);
    // lacking the files that say what it is held to, it holds the folder for what only reads it
    const left = (within: string[]) =>
      notHeldToPart(
        {
          caller: withinFiles(alice, within),
          runtime: { principal: ({ caller }) => verifyToken(caller, PUBLIC) },
        },
        [{ uri: "resource://notes/roof" }, { uri: "resource://notes/shed" }],
      ).map(({ uri }) => uri);
    expect(part(withinFiles(alice, ["notes", WITHOUT_COLLECTIONS]))).toBe(true);
    expect(left(["notes/roof", WITHOUT_COLLECTIONS])).toEqual(["resource://notes/roof"]);
    expect(left(["notes", "!notes/roof/secret", WITHOUT_COLLECTIONS])).toEqual([
      "resource://notes/shed",
    ]);
    // held twice: to the part that both choose
    expect(part(withinFiles(withinFiles(alice, ["notes/roof/docs"]), ["notes"]))).toBe(true);
    const spaced = withinFiles(alice, ["notes/Mes idées"]);
    expect(part(spaced, "resource://notes/Mes%20id%C3%A9es")).toBe(false);
  });

  test("names with spaces, accents and signs are the names they are", () => {
    const at = reach(withinFiles(alice, ["notes/Mes idées/50% & plus.md"]));
    expect(at("notes/Mes%20id%C3%A9es/50%25%20&%20plus.md")).toBe("write");
    expect(at("notes/Mes%20id%C3%A9es/autre.md")).toBe("hidden");
  });

  test("too many are refused, in words that help", () => {
    expect(() => withinFiles(alice, Array(201).fill("notes/a.md"))).toThrow(/name the folders/);
    expect(() => withinFiles(alice, ["x".repeat(30_000)])).toThrow(/name the folders/);
  });
});

describe("an agent that only reads", () => {
  const facts = (access: "read" | "write") => ({
    runtime: "alice/app",
    owner: "alice",
    operation: "run",
    needs: access,
    command: { id: "org.example/x", access, expose: ["agent"] },
    rights: {},
  });

  test("runs what reads, and nothing that writes, though its user is the owner", () => {
    for (const token of [
      onlyReading(asAgent(alice, "assistant")),
      asAgent(onlyReading(alice), "a"),
    ]) {
      expect(authorize(token, PUBLIC, facts("read"))).toBe("alice");
      expect(() => authorize(token, PUBLIC, facts("write"))).toThrow("may not run org.example/x");
      expect(() => authorizeProfileWrite(token, PUBLIC, "alice")).toThrow("may not write");
      expect(agentOf(verifyToken(token, PUBLIC).agent ?? "").reads).toBe(true);
    }
    expect(authorize(asAgent(alice, "assistant"), PUBLIC, facts("write"))).toBe("alice");
  });

  test("writes no file, also those it is held to, and what is added later gives nothing back", () => {
    const rules: PathRule[] = [{ path: "resource://notes/secret", mode: "hidden" }];
    const at = reach(onlyReading(withinFiles(alice, ["notes"])), rules);
    expect([at("notes/a.md"), at("notes/secret/a.md"), at("work/a.md")]).toEqual([
      "read",
      "hidden",
      "hidden",
    ]);
    const later = attenuate(onlyReading(alice), "reads(false); agent({name});", { name: "b" });
    expect(reach(later)("notes/a.md")).toBe("read");
    expect(() => authorize(later, PUBLIC, facts("write"))).toThrow();
  });

  test("its name says so wherever it goes", () => {
    const { agent = "" } = verifyToken(
      onlyReading(withinFiles(asAgent(alice, "x"), ["a"])),
      PUBLIC,
    );
    expect(agentOf(agent)).toEqual({ name: "x", within: [["a"]], reads: true });
    expect(agentOf("x")).toEqual({ name: "x", within: [] });
  });
});

describe("an agent with connections to outside services", () => {
  const named = (token: string) => verifyToken(token, PUBLIC).agent ?? "";

  test("uses those of its conversation alone; where nothing says which, any", () => {
    const agent = named(withConnections(asAgent(alice, "assistant"), ["shop", 'a "b"\n[c]']));
    expect(mayConnect(agent, "shop")).toBe(true);
    expect(mayConnect(agent, 'a "b"\n[c]')).toBe(true);
    expect(mayConnect(agent, "wiki")).toBe(false);
    expect(mayConnect(named(withConnections(alice, [])), "shop")).toBe(false);
    expect(mayConnect(named(asAgent(alice, "assistant")), "shop")).toBe(true);
  });

  test("a second set only narrows; so does one that says nothing readable", () => {
    const token = withConnections(asAgent(alice, "assistant"), ["shop", "wiki"]);
    const less = named(withConnections(token, ["wiki", "mail"]));
    expect(["shop", "wiki", "mail"].filter((id) => mayConnect(less, id))).toEqual(["wiki"]);
    for (const ids of ["nonsense", '{"a":1}', "[1]"])
      expect(mayConnect(named(attenuate(token, "outside({ids});", { ids })), "shop"), ids).toBe(
        false,
      );
  });

  test("they say nothing of files, and it stays the same agent when they change", () => {
    const token = withinFiles(asAgent(alice, "assistant"), ["notes"]);
    const [some, none] = [
      named(withConnections(token, ["shop"])),
      named(withConnections(token, [])),
    ];
    expect(agentOf(some)).toEqual({
      name: "assistant",
      within: [["notes"]],
      outside: [["shop"]],
    });
    expect(reach(withConnections(token, ["shop"]))("notes/a.md")).toBe("write");
    expect(reach(withConnections(asAgent(alice, "assistant"), []))("work/a.md")).toBe("write");
    expect(sameAgent(some, none)).toBe(true);
    expect(sameAgentAs(some)).toBe(named(token));
    expect(sameAgentAs("assistant")).toBe("assistant");
    expect(sameAgent(some, named(asAgent(alice, "assistant")))).toBe(false);
    expect(sameAgent(undefined, some)).toBe(false);
  });
});
