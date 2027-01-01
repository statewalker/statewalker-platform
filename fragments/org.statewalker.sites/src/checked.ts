// What verifies a text written from files, for the fragments that write other texts than sites:
// exact words, numbers and names compared by code, and the request that judges a statement by its
// sources alone.

export { linkTo } from "./addresses.js";
export { COMPUTED, type Computed, computedOf } from "./computed.js";
export { headsOf } from "./heads.js";
export { escaped, type Fact, quoteOf, type Statement } from "./page.js";
export { support, type Verdict } from "./prompts.js";
export { claimOf, codeCheck } from "./verify.js";
export { hashOf, holds, numbersIn, plain } from "./words.js";
