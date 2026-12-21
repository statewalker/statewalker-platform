// The types hello's tokens give their callers (statewalker-root research 08, kernel schema API):
// pinned on the Valibot api.ts, kept when api.ts moves to `@statewalker/core.kernel/schema`.

import type { ArgsOf, ErrorsOf, ResultOf } from "@statewalker/core.kernel";
import { expectTypeOf, test } from "vitest";
import type {
  CountGreetings,
  Greet,
  GreetingJob,
  GreetingJobStatus,
  Greetings,
  GreetLater,
  ShowHello,
} from "../src/api.js";

test("the tokens' argument, result and error types", () => {
  expectTypeOf<ArgsOf<typeof Greet>>().toEqualTypeOf<{ name: string }>();
  expectTypeOf<ResultOf<typeof Greet>>().toEqualTypeOf<{ message: string; count: number }>();
  // biome-ignore lint/complexity/noBannedTypes: an empty strict object is `{}`, as with Valibot
  expectTypeOf<ArgsOf<typeof CountGreetings>>().toEqualTypeOf<{}>();
  expectTypeOf<ResultOf<typeof CountGreetings>>().toEqualTypeOf<{
    count: number;
    last: string | null;
  }>();
  expectTypeOf<ArgsOf<typeof GreetLater>>().toEqualTypeOf<{ name: string; seconds: number }>();
  expectTypeOf<ResultOf<typeof GreetLater>>().toEqualTypeOf<{ job: string }>();
  expectTypeOf<ResultOf<typeof GreetingJob>>().toEqualTypeOf<{
    status: string;
    output?: { message: string; count: number } | undefined;
    error?: unknown;
  }>();
  expectTypeOf<ErrorsOf<typeof GreetingJob>>().toEqualTypeOf<{ "not-found": { job: string } }>();
  expectTypeOf<ResultOf<typeof ShowHello>>().toEqualTypeOf<{ surfaceId: string }>();
  expectTypeOf<Greetings>().toEqualTypeOf<{ count: number; last: string | null }>();
  expectTypeOf<GreetingJobStatus>().toEqualTypeOf<ResultOf<typeof GreetingJob>>();
});
