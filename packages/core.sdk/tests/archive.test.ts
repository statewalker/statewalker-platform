// A definition read from its compiled text, never run (src/archive.ts): every field is found, or
// the text is refused, whatever the fields before it hold.

import { expect, test } from "vitest";
import { readFragmentFacts } from "../src/archive.js";

const all = { id: "org.example.x", client: "./client.tsx", loader: true, server: true };
const definition = (before: string) =>
  `export default defineFragment({id:"org.example.x",contributes:[${before}],client:{source:"./client.tsx"},bindings:{loader:!0},server});`;

test.each([
  ["nothing", ""],
  ["a quote in a regular expression", 't=>t.replace(/"/g,"")'],
  ["an apostrophe in one", "t=>t.replace(/'/g,`x`)"],
  ["brackets in one", "t=>/\\(/.test(t)&&/\\)/.test(t)||/[)/}\\]]/.exec(t)"],
  ["one returned", 't=>{return/["(]/.test(t)}'],
  ["divisions", 'a=>(a+1)/2+a.b/3+a[0]/4+"/"'],
  ["a template in a template", 't=>`${t.map(x=>`"${x}`).join("}")}"`'],
  ["a comment", '/* @__PURE__ */f("don\'t")'],
])("the fields after %s are read", (_name, before) => {
  expect(readFragmentFacts(definition(before))).toEqual(all);
});

test("text that can't be followed is refused, and so are fields from elsewhere", () => {
  expect(() => readFragmentFacts('defineFragment({id:"a",x:"open')).toThrow(/can't be read/);
  expect(() => readFragmentFacts('defineFragment({id:"a",...rest})')).toThrow(/\.\.\.rest/);
});
