// Agents in the access model (statewalker/statewalker-root#858, the access ADR's amendment): a
// token narrowed for an agent carries `agent(<name>)` in a later block; path rules may name agents
// (`agent: true`); fragments contribute default rules that only narrow, under the owner's. An
// agent never gets more than its user: not through the fact, not through a rule, not through a
// default.

import { generateKeypair } from "@statewalker/webrun-biscuit";
import { describe, expect, test } from "vitest";
import { type Access, type PathRule, pathAccess, type Subject } from "../../src/access/index.js";
import {
  asAgent,
  attenuate,
  authorized,
  hex,
  issueToken,
  verifyToken,
} from "../../src/access/tokens.js";

const root = generateKeypair();
const SECRET = hex(root.secretKey);
const PUBLIC = hex(root.publicKey);

describe("an agent's token", () => {
  test("a session token is no agent's; narrowed for an agent, it names the agent", () => {
    const token = issueToken(SECRET, "alice");
    expect(verifyToken(token, PUBLIC).agent).toBeUndefined();
    const agent = asAgent(token, "assistant");
    const seen = verifyToken(agent, PUBLIC);
    expect(seen.user).toBe("alice");
    expect(seen.agent).toBe("assistant");
  });

  test("narrowing an agent's token further keeps it an agent's", () => {
    const agent = asAgent(issueToken(SECRET, "alice"), "assistant");
    const narrower = attenuate(agent, 'check if operation("run");');
    expect(verifyToken(narrower, PUBLIC).agent).toBe("assistant");
  });

  test("an agent's fact never changes its user or teams", () => {
    const token = issueToken(SECRET, "alice", { teams: ["acme"] });
    const forged = attenuate(token, 'agent("x"); user("bob"); team("admins");');
    const seen = verifyToken(forged, PUBLIC);
    expect(seen.user).toBe("alice");
    expect(seen.teams).toEqual(["acme"]);
    expect(seen.agent).toBe("x");
  });
});

const GIT = "resource://p/.git";
const rulesOf = (...rules: PathRule[]) => rules;
const at = (rules: PathRule[], subject: Subject, uri: string, defaults: PathRule[] = []): Access =>
  pathAccess(rules, subject, defaults)(uri);
const alice: Subject = { user: "alice", level: "write" };
const aliceAgent: Subject = { ...alice, agent: "assistant" };
const hideGit: PathRule = { path: "resource://**/.git", mode: "hidden", agent: true };

describe("rules naming agents", () => {
  test("a rule for agents narrows the agent, not its user", () => {
    const rules = rulesOf({ path: "resource://p/secret", mode: "hidden", agent: true });
    expect(at(rules, alice, "resource://p/secret/a")).toBe("write");
    expect(at(rules, aliceAgent, "resource://p/secret/a")).toBe("hidden");
  });

  test("a more specific rule for agents never widens what the user may do", () => {
    const rules = rulesOf(
      { path: "resource://p/secret", mode: "hidden", user: "alice" },
      { path: "resource://p/secret/x", mode: "write", agent: true },
    );
    expect(at(rules, alice, "resource://p/secret/x")).toBe("hidden");
    expect(at(rules, aliceAgent, "resource://p/secret/x")).toBe("hidden");
  });

  test("an agent never exceeds its user's level", () => {
    const viewer: Subject = { user: "bob", level: "read", agent: "assistant" };
    const rules = rulesOf({ path: "resource://p", mode: "write", agent: true });
    expect(at(rules, viewer, "resource://p/a")).toBe("read");
  });
});

describe("a fragment's default rules", () => {
  test("hide .git from agents, anywhere, and from no one else", () => {
    for (const uri of [GIT, `${GIT}/config`, "resource://p/sub/.git/HEAD"])
      expect(at([], aliceAgent, uri, [hideGit])).toBe("hidden");
    expect(at([], alice, `${GIT}/config`, [hideGit])).toBe("write");
    expect(at([], aliceAgent, "resource://p/.gitignore", [hideGit])).toBe("write");
  });

  test("only narrow: a default granting more gives nothing", () => {
    const viewer: Subject = { user: "bob", level: "read" };
    const wide: PathRule = { path: "resource://p", mode: "write" };
    expect(at([], viewer, "resource://p/a", [wide])).toBe("read");
    const owners: PathRule[] = [{ path: "resource://p/locked", mode: "hidden" }];
    expect(at(owners, alice, "resource://p/locked/a", [wide])).toBe("hidden");
  });

  test("the owner grants agents what a default hides, with a rule for agents", () => {
    const grant: PathRule = { path: GIT, mode: "read", agent: true };
    expect(at([grant], aliceAgent, `${GIT}/HEAD`, [hideGit])).toBe("read");
    // only where the grant reaches
    expect(at([grant], aliceAgent, "resource://q/.git/HEAD", [hideGit])).toBe("hidden");
  });

  test("an owner's rule that does not name agents does not lift a default for agents", () => {
    const broad: PathRule = { path: "resource://p", mode: "write" };
    expect(at([broad], aliceAgent, `${GIT}/HEAD`, [hideGit])).toBe("hidden");
  });

  test("a broader owner's rule for agents, even one that narrows, leaves the default (gate #344)", () => {
    const readOnly: PathRule = { path: "resource://p", mode: "read", agent: true };
    expect(at([readOnly], aliceAgent, `${GIT}/config`, [hideGit])).toBe("hidden");
    expect(at([readOnly], aliceAgent, "resource://p/a.txt", [hideGit])).toBe("read");
    const everywhere: PathRule = { path: "resource://**", mode: "write", agent: true };
    expect(at([everywhere], aliceAgent, `${GIT}/HEAD`, [hideGit])).toBe("hidden");
    // globs ending in a wildcard name nothing: they leave the default (gate #344, pass 2)
    for (const path of ["resource://p/**", "resource://p/*", "resource://**/*", "resource://*/**"])
      expect(at([{ path, mode: "write", agent: true }], aliceAgent, `${GIT}/HEAD`, [hideGit])).toBe(
        "hidden",
      );
    expect(
      at([{ path: "resource://p/**", mode: "read", agent: true }], aliceAgent, "resource://p/a", [
        hideGit,
      ]),
    ).toBe("read");
    // a grant under the defaulted folder lifts it there only
    const config: PathRule = { path: `${GIT}/config`, mode: "read", agent: true };
    expect(at([config], aliceAgent, `${GIT}/config`, [hideGit])).toBe("read");
    expect(at([config], aliceAgent, `${GIT}/HEAD`, [hideGit])).toBe("hidden");
    // a glob grant naming the same folder lifts it too
    const globGrant: PathRule = { path: "resource://*/.git", mode: "read", agent: true };
    expect(at([globGrant], aliceAgent, `${GIT}/HEAD`, [hideGit])).toBe("read");
    expect(at([globGrant], aliceAgent, "resource://notes/.git/HEAD", [hideGit])).toBe("read");
    expect(at([globGrant], aliceAgent, "resource://notes/sub/.git/HEAD", [hideGit])).toBe("hidden");
  });

  test("a grant never gives the agent more than its user", () => {
    const rules = rulesOf(
      { path: GIT, mode: "read", user: "alice" },
      { path: GIT, mode: "write", agent: true },
    );
    expect(at(rules, aliceAgent, `${GIT}/HEAD`, [hideGit])).toBe("read");
  });
});

describe("an agent's commands (statewalker/statewalker-platform#363)", () => {
  const facts = (expose: string[]) => ({
    runtime: "alice/w",
    owner: "alice",
    operation: "run",
    needs: "read" as const,
    rights: {},
    command: { id: "x/cmd", access: "read" as const, expose },
  });
  test("an agent runs only what is exposed to agents; its user runs anything", () => {
    const token = issueToken(SECRET, "alice");
    const agent = asAgent(token, "assistant");
    expect(authorized(agent, PUBLIC, facts(["agent"])).agent).toBe("assistant");
    expect(() => authorized(agent, PUBLIC, facts([]))).toThrow(/not exposed to agents/);
    expect(() => authorized(agent, PUBLIC, facts(["mcp"]))).toThrow(/not exposed to agents/);
    expect(authorized(token, PUBLIC, facts([])).user).toBe("alice");
  });
});
