// A count of a script's steps (statewalker/statewalker-root#1143, point 21), for a host that can't end
// a Worker that never yields (a self-run workerd: a loop without end would stop the whole server,
// statewalker/statewalker-platform#736). Every turn of a loop and every call of a function counts
// one, and past the limit each throws; a run given up is past it at once. It guards against mistakes, not against ill will:
// a built-in that takes forever (a regular expression) is not counted.
//
// Nothing is added on a line of its own, so the bundle's source map still gives the right lines.

import { type Node, parse } from "acorn";

/** The module the counted code imports its counter from. */
export const STEPS_MODULE = "steps.js";
const STEP = "__statewalkerStep";

/** The counter's module: `reset` starts a run's count, `end` puts it past the limit for good. */
export const stepsModule = (limit: number): string => `let steps = 0;
let start = 0;
export const reset = () => { steps = start; };
export const end = () => { steps = start = Infinity; };
export const step = () => {
  if (++steps > ${limit}) throw new Error("The script was ended: it ran for too long without a pause");
};
`;

type Body = Node & { type: string; body?: unknown };
const LOOPS = new Set([
  "WhileStatement",
  "DoWhileStatement",
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
]);
const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/** `code`, a module, counting its steps with `STEPS_MODULE`. */
export function countSteps(code: string): string {
  const added: [at: number, text: string][] = [];
  const call = `${STEP}();`;
  /** Where a block's first statement goes, after its directives ("use strict"). */
  const startOf = (block: Body) => {
    let at = block.start + 1;
    for (const statement of block.body as (Node & { directive?: string })[]) {
      if (!statement.directive) break;
      at = statement.end;
    }
    return at;
  };
  // no recursion: a bundle nests deeper than the stack
  const stack: unknown[] = [parse(code, { ecmaVersion: "latest", sourceType: "module" })];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== "object") continue;
    if (Array.isArray(node)) {
      for (const n of node) stack.push(n);
      continue;
    }
    const { type, body } = node as Body;
    const block = body as Body | undefined;
    if (LOOPS.has(type) && block) {
      if (block.type === "BlockStatement") added.push([block.start + 1, call]);
      else added.push([block.start, `{${call}`], [block.end, "}"]);
    } else if (FUNCTIONS.has(type) && block) {
      if (block.type === "BlockStatement") added.push([startOf(block), `;${call}`]);
      else added.push([block.start, `(${STEP}(),`], [block.end, ")"]);
    }
    for (const value of Object.values(node))
      if (value && typeof value === "object" && !(value instanceof RegExp)) stack.push(value);
  }
  added.sort((a, b) => a[0] - b[0]);
  const parts = [`import{step as ${STEP}}from"./${STEPS_MODULE}";`];
  let at = 0;
  for (const [place, text] of added) {
    parts.push(code.slice(at, place), text);
    at = place;
  }
  parts.push(code.slice(at));
  return parts.join("");
}
