// A session's events as the steps a chat draws: each tool's answer with its call, and what a command
// answered.

import { expect, test } from "vitest";
import { answerOf, argsOf, type SessionEvent, stepsOf } from "../src/api.js";

const call = (id: string, at = 1): SessionEvent => ({
  role: "tool",
  text: "find {}",
  at,
  tool: { id, name: "find", command: "x/find" },
});
const answer = (id: string | undefined, text: string, ok = true): SessionEvent => ({
  role: "tool",
  text: `${ok ? "answered" : "failed"}: ${text}`,
  at: 1,
  tool: { ...(id ? { id } : {}), ok },
});
const said: SessionEvent = { role: "agent", text: "Done", at: 1 };

test("puts each answer with its call, whatever their order", () => {
  const steps = stepsOf([call("a"), call("b"), answer("b", '{"n":2}'), answer("a", "[1]"), said]);
  expect(steps.map((s) => [s.call, answerOf(s)])).toEqual([
    ["call:1:a", [1]],
    ["call:1:b", { n: 2 }],
    [undefined, undefined],
  ]);
  // the same id in another turn is another call
  expect(stepsOf([call("a", 1), call("a", 2)]).map((s) => s.call)).toEqual([
    "call:1:a",
    "call:2:a",
  ]);
});

test("the answer of a call that waited on an approval goes to that call", () => {
  const waiting = (id: string, approval: string): SessionEvent => {
    const event = call(id);
    return { ...event, tool: { ...event.tool, approval } };
  };
  const answered = (approval: string, text: string, ok = true): SessionEvent => {
    const event = answer(undefined, text, ok);
    return { ...event, tool: { ...event.tool, approval } };
  };
  // allowed, then denied, in the order they were asked
  const steps = stepsOf([
    waiting("a", "p1"),
    waiting("b", "p2"),
    answered("p1", "1"),
    answered("p2", "denied", false),
  ]);
  expect(steps.map((s) => [s.call, answerOf(s), s.answer?.tool?.ok])).toEqual([
    ["call:1:a", 1, true],
    ["call:1:b", undefined, false],
  ]);
  // the same call twice waits on one approval
  const twice = stepsOf([waiting("a", "p1"), waiting("b", "p1"), answered("p1", "1")]);
  expect(twice.map(answerOf)).toEqual([1, 1]);
  // a second approval of the same call; with two calls waiting, it could be either's
  expect(stepsOf([waiting("a", "p1"), answered("p2", "1")]).map(answerOf)).toEqual([1]);
  expect(
    stepsOf([waiting("a", "p1"), waiting("b", "p2"), answered("p3", "1")]).map((s) => s.answer),
  ).toEqual([undefined, undefined, undefined]);
  // one that names nothing known is no call's
  expect(stepsOf([call("a"), answer(undefined, "2")]).map((s) => s.answer)).toEqual([
    undefined,
    undefined,
  ]);
});

test("a call's arguments are the JSON after its name", () => {
  expect(argsOf({ ...said, text: 'find {"q":"a b"}' })).toEqual({ q: "a b" });
  expect(argsOf({ ...said, text: "find" })).toBeUndefined();
});

test("a failed call, an unfinished one, a cut answer and a tool that is no command answer nothing", () => {
  const { command: _, ...tool } = call("a").tool ?? {};
  for (const events of [
    [call("a"), answer("a", "no", false)],
    [call("a")],
    [call("a"), answer("a", '{"cut')],
    [{ ...call("a"), tool }, answer("a", "{}")],
  ])
    expect(stepsOf(events).map(answerOf)).toEqual([undefined]);
});

test("events of before, and an answer whose call is gone, stay as they are", () => {
  const old: SessionEvent = { role: "tool", text: "find {}", at: 1 };
  expect(stepsOf([old])).toEqual([{ event: old }]);
  expect(stepsOf([answer("z", "1")])).toEqual([{ event: answer("z", "1") }]);
});
