// Which addresses are read: a public host's, by its name and by the number it leads to.

import { expect, test } from "vitest";
import { isPublicNumber, mayBePublic, pageAddress } from "../src/address.js";

const isPublic = (text: string) => {
  const url = pageAddress(text);
  return url && mayBePublic(url);
};

test("what is typed becomes a page's address", () => {
  expect(pageAddress(" example.com/a#b ")?.href).toBe("https://example.com/a");
  expect(pageAddress("http://example.com:8080/")?.href).toBe("http://example.com:8080/");
  expect(pageAddress("example.com:8080/a")?.href).toBe("https://example.com:8080/a");
  for (const no of [
    "",
    "two words",
    "ftp://example.com/",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://me:pw@example.com/",
  ])
    expect(pageAddress(no), no).toBeUndefined();
});

test.each([
  "localhost:3000",
  "http://a.localhost/",
  "http://printer.local/",
  "http://metadata.google.internal./",
  "http://intranet/",
  "http://127.0.0.1/",
  "http://2130706433/",
  "http://0x7f.1/",
  "http://10.1.2.3/",
  "http://172.31.0.1/",
  "http://192.168.1.1/",
  "http://169.254.169.254/",
  "http://100.64.0.1/",
  "http://0.0.0.0/",
  "http://255.255.255.255/",
  "http://[::1]/",
  "http://[::]/",
  "http://[::ffff:10.0.0.1]/",
  "http://[64:ff9b::7f00:1]/",
  "http://[fe80::1]/",
  "http://[fd00::1]/",
  "http://[2002:7f00:1::]/",
])("no public host: %s", (address) => {
  expect(isPublic(address)).toBe(false);
});

test.each([
  "example.com",
  "http://93.184.215.14/",
  "http://172.32.0.1/",
  "http://[2606:2800::1]/",
  "http://[::ffff:8.8.8.8]/",
])("a public host: %s", (address) => {
  expect(isPublic(address)).toBe(true);
});

test("the numbers names lead to, as a resolver writes them", () => {
  for (const no of ["127.0.0.1", "::ffff:127.0.0.1", "fe80::1%eth0", "", "x"])
    expect(isPublicNumber(no), no).toBe(false);
  for (const yes of ["1.1.1.1", "2a00:1450:4007::200e"])
    expect(isPublicNumber(yes), yes).toBe(true);
});
