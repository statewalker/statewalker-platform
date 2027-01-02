import { expect, test } from "vitest";
import { shownError } from "../src/command-checks.js";

test("an error shown to who administers the runtime keeps no path, credential or key", () => {
  const shown = (text: string) => shownError(new Error(text));
  expect(shown("ENOENT: no such file, open '/srv/data/alice/x.db'")).toBe(
    "ENOENT: no such file, open '…/x.db'",
  );
  expect(shown("GET https://bob:pw@s3.example.com/b/k?sig=abc failed")).toBe(
    "GET https://s3.example.com failed",
  );
  expect(shown("GET https://bob:p@w/x@s3.example.com/b failed")).not.toContain("w/x");
  expect(shown("api_key=sk-12345678 refused")).toBe("api_key=… refused");
  expect(shown('{"apiKey":"abc123def"}')).toBe('{"apiKey":"…"}');
  expect(shown("no access to /etc")).toBe("no access to …/etc");
  const started = performance.now();
  shown("a.".repeat(100_000));
  expect(performance.now() - started).toBeLessThan(100);
  expect(shown(`bad token: ${"ab1".repeat(4)}`)).toBe("bad token: …");
  expect(shown(`key ${"a1".repeat(20)} refused`)).not.toContain("a1a1");
  expect(shown("in C:\\Users\\bob\\x.txt")).toBe("in …/x.txt");
  expect(shown("first\n    at secret (file.js)")).toBe("first");
  expect(shown("No such branch: feature/a")).toBe("No such branch: feature/a");
});
