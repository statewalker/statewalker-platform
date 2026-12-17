// The sandbox's grant (statewalker/statewalker-root#848, S1 and S3; apps/sandbox's broker tests):
// deny-by-default, never a system command nor the sandbox's own, a folder only as a resource URI
// with no `.` or `..`, network only as http(s) origins; and the Biscuit block a grant narrows the
// page's token with.

import { describe, expect, test } from "vitest";
import {
  checkGrant,
  EMPTY_GRANT,
  FILE_COMMANDS,
  grantedCommands,
  inFolder,
  isGrantable,
  narrowing,
  SandboxGrantError,
} from "../src/grant.js";

describe("the grant", () => {
  test("is empty by default", () => {
    expect(EMPTY_GRANT).toEqual({ commands: [], network: [] });
    expect(checkGrant({ commands: [], network: [] })).toEqual(EMPTY_GRANT);
  });

  test("never grants a system fragment's command, nor the sandbox's own", () => {
    expect(isGrantable("org.statewalker.notes/list")).toBe(true);
    expect(isGrantable("system.files/read")).toBe(false);
    expect(isGrantable("system.fragments/install")).toBe(false);
    expect(isGrantable("org.statewalker.sandbox/set-grant")).toBe(false);
    for (const command of [
      "system.fragments/install",
      "system.profile/read-secret",
      "system.security/issue",
      "org.statewalker.sandbox/set-grant",
    ])
      expect(() => checkGrant({ commands: [command], network: [] })).toThrow(SandboxGrantError);
  });

  test("refuses a malformed command id, and one the runtime does not offer", () => {
    expect(() => checkGrant({ commands: ["list"], network: [] })).toThrow(/not a command id/);
    expect(() => checkGrant({ commands: ["a/b/c"], network: [] })).toThrow(/not a command id/);
    expect(() =>
      checkGrant({ commands: ["org.statewalker.notes/add"], network: [] }, [
        "org.statewalker.notes/list",
      ]),
    ).toThrow(/not offered/);
    expect(
      checkGrant({ commands: ["org.statewalker.notes/list"], network: [] }, [
        "org.statewalker.notes/list",
      ]).commands,
    ).toEqual(["org.statewalker.notes/list"]);
  });

  test("the folder is a resource URI with no . or .. segment", () => {
    expect(checkGrant({ folder: "resource://notes/demo/", commands: [], network: [] }).folder).toBe(
      "resource://notes/demo",
    );
    expect(checkGrant({ folder: "resource://notes", commands: [], network: [] }).folder).toBe(
      "resource://notes",
    );
    expect(checkGrant({ folder: "", commands: [], network: [] }).folder).toBeUndefined();
    for (const folder of [
      "/projects/demo",
      "notes/demo",
      "resource://notes/../other",
      "resource://notes/./demo",
      "resource://notes\\demo",
      "resource://",
      "file:///etc",
      "resource://notes/demo/%2e%2e",
      "resource://notes/%2E./x",
      "resource://notes/a%2f..",
      "resource://notes/a%5c..",
      "resource://notes/%zz",
      "resource://no%74es/demo",
      // gate pass 2 of #303: what the URL parser strips or moves elsewhere
      "resource://notes/demo/.\t.",
      "resource://notes/demo/..\n",
      "resource://notes/demo/.\r.",
      "resource://notes/demo/ ..",
      "resource://notes/demo?x",
      "resource://notes/#/demo",
      "resource://u@notes/demo",
      "resource://not\tes/demo",
      "resource://notes:1/demo",
    ])
      expect(() => checkGrant({ folder, commands: [], network: [] }), folder).toThrow(
        /not a folder/,
      );
  });

  test("network entries are http(s) origins", () => {
    expect(
      checkGrant({ commands: [], network: ["https://api.example.org", "http://127.0.0.1:8080/"] })
        .network,
    ).toEqual(["https://api.example.org", "http://127.0.0.1:8080"]);
    for (const entry of ["ftp://example.org", "https://example.org/path", "example.org", "data:,x"])
      expect(() => checkGrant({ commands: [], network: [entry] }), entry).toThrow(/origin/);
  });
});

describe("the folder", () => {
  const grant = checkGrant({ folder: "resource://notes/demo", commands: [], network: [] });
  test("is the sandbox's /", () => {
    expect(inFolder(grant, "/")).toBe("resource://notes/demo");
    expect(inFolder(grant, "hello.txt")).toBe("resource://notes/demo/hello.txt");
    expect(inFolder(grant, "/a/b.md")).toBe("resource://notes/demo/a/b.md");
  });
  test("refuses .. with either slash, and everything without a folder", () => {
    expect(() => inFolder(grant, "../secret.md")).toThrow(/leaves the granted folder/);
    expect(() => inFolder(grant, "a\\..\\..\\b")).toThrow(/leaves the granted folder/);
    expect(() => inFolder(grant, "./x")).toThrow(/leaves the granted folder/);
    expect(() => inFolder(EMPTY_GRANT, "x")).toThrow(/no folder/);
  });
  test("a path is literal names: an encoded dot segment never climbs out (gate pass 1 of #303)", () => {
    for (const path of [
      "%2e%2e/secret.md",
      ".%2E/x",
      "..%2fsecret.md",
      "%2E%2E\\x",
      "a/%2e%2e/%2e%2e/x",
    ]) {
      const uri = inFolder(grant, path);
      // the URL parser resolves no dot segment out of it, and the files layer's decoding gives the
      // literal names back
      const resolved = new URL(uri);
      expect(resolved.href, path).toBe(uri);
      expect(resolved.href.startsWith("resource://notes/demo/"), path).toBe(true);
      expect(decodeURIComponent(resolved.pathname).startsWith("/demo/"), path).toBe(true);
    }
    expect(inFolder(grant, "%2e%2e/secret.md")).toBe("resource://notes/demo/%252e%252e/secret.md");
    expect(inFolder(grant, "my notes/a b.md")).toBe("resource://notes/demo/my%20notes/a%20b.md");
  });
});

describe("the narrowing", () => {
  test("names the granted commands, and the file commands only with a folder", () => {
    expect(grantedCommands(EMPTY_GRANT)).toEqual([]);
    const commands = ["org.statewalker.notes/list"];
    expect(grantedCommands(checkGrant({ commands, network: [] }))).toEqual(commands);
    expect(
      grantedCommands(checkGrant({ folder: "resource://notes/demo", commands, network: [] })),
    ).toEqual([...commands, ...FILE_COMMANDS]);
  });

  test("is one fact per command and one check, every value a parameter", () => {
    // even a value checkGrant would refuse stays a term, never Datalog text
    const { code, params } = narrowing({
      commands: ['org.statewalker.x/a"); check if true; ("'],
      network: [],
    });
    expect(code).toContain('check if operation("run"), command($c), granted($c);');
    expect(code).not.toContain("check if true");
    expect(Object.values(params)).toEqual(['org.statewalker.x/a"); check if true; ("']);
    expect(narrowing(EMPTY_GRANT)).toEqual({
      code: 'check if operation("run"), command($c), granted($c);',
      params: {},
    });
  });
});
