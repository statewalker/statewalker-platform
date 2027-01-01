// Which address a visitor comes from: the connection's own, or what a proxy in front says.

import { expect, test } from "vitest";
import { tellVisitor } from "../src/visitor-address.js";

const told = (peer: string | undefined, sent: Record<string, string> = {}, proxies?: string) => {
  const headers = new Headers(sent);
  tellVisitor(headers, peer, proxies);
  return Object.fromEntries(headers);
};
const WRITTEN = { "x-forwarded-for": "9.9.9.9", "cf-connecting-ip": "8.8.8.8", accept: "*/*" };

test("with no proxy in front, a visitor is where they connect from, whatever they write", () => {
  for (const [peer, address] of [
    ["203.0.113.7", "203.0.113.7"],
    ["203.0.113.7:4433", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:DB8::1", "2001:db8::1"],
    ["[2001:db8::1]:4433", "2001:db8::1"],
    ["172.32.0.1", "172.32.0.1"],
    ["100.128.0.1", "100.128.0.1"],
  ] as const)
    expect(told(peer, WRITTEN), peer).toEqual({ accept: "*/*", "x-forwarded-for": address });
});

test("a proxy on the machine, its private network or named by the operator says who connects", () => {
  for (const peer of [
    "127.0.0.1",
    "::1",
    "172.18.0.3",
    "10.0.0.2",
    "100.64.1.1",
    "fd00::2",
    "fe80::1%eth0",
  ])
    expect(told(peer, WRITTEN), peer).toEqual(WRITTEN);
  expect(told("203.0.113.7", WRITTEN, "198.51.100.1, 203.0.113.7")).toEqual(WRITTEN);
  expect(told("203.0.113.77", WRITTEN, "203.0.113.7")).not.toEqual(WRITTEN);
  // a network of them, as a provider of proxies lists its own
  const networks = "172.64.0.0/13 2606:4700::/32";
  for (const peer of ["172.70.1.9", "172.64.0.1", "[2606:4700:10::1]:443"])
    expect(told(peer, WRITTEN, networks), peer).toEqual(WRITTEN);
  for (const peer of ["172.72.0.1", "2606:4701::1"])
    expect(told(peer, WRITTEN, networks), peer).not.toEqual(WRITTEN);
  // what is no address names nobody
  for (const wrong of [
    "203.0.113.0/",
    "203.0.113.0/x",
    "203.0.113.0/33",
    "proxy",
    "/0",
    "300.0.0.0/0",
    "::/0",
  ])
    expect(told("203.0.113.7", WRITTEN, wrong), wrong).not.toEqual(WRITTEN);
  // one that says nothing is the visitor
  expect(told("127.0.0.1")).toEqual({ "x-forwarded-for": "127.0.0.1" });
});

test("a host that does not know the connection's address changes nothing", () => {
  expect(told(undefined, WRITTEN)).toEqual(WRITTEN);
  expect(told("", WRITTEN)).toEqual(WRITTEN);
});
