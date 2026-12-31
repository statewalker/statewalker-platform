// Why files are not read, by the code of the commands' error.

import { fail } from "@statewalker/core.sdk";
import type { QuerySql } from "./api.js";

export class Refused extends Error {
  readonly code: string;
  readonly data: Record<string, unknown>;
  constructor(code: string, data: Record<string, unknown> = {}) {
    super(code);
    this.code = code;
    this.data = data;
  }
}

/** `act`, what it refuses said as `token`'s error. */
export async function refusing<T>(token: object, act: () => Promise<T>): Promise<T> {
  try {
    return await act();
  } catch (e) {
    if (e instanceof Refused)
      return fail(token as typeof QuerySql, e.code as "sql", e.data as { message: string });
    throw e;
  }
}
