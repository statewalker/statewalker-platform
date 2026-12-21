// How the files commands fail (ADR fragment-declaration-api, point 10): a helper that meets a
// failure its caller can act on (no selection, a URI naming nothing, a storage out of reach)
// throws a `Refusal`, and the command running it answers it as its token's declared error
// (`fail`), its message the token's. A refusal a command does not declare ends as `internal`.

import {
  type ArgsOf,
  type CommandToken,
  type Ctx,
  fail,
  fillParams,
  type ResultOf,
  type Workspace,
} from "@statewalker/core.kernel";

/** A declared error of the command that runs into it: its code and data. Its own message (where
 * no command answers it: a view's load) says what the command's would. */
export class Refusal extends Error {
  readonly code: string;
  readonly data: Record<string, unknown>;
  constructor(code: string, data: Record<string, unknown>, message: string) {
    super(fillParams(message, data));
    this.name = "Refusal";
    this.code = code;
    this.data = data;
  }
}

// biome-ignore lint/suspicious/noExplicitAny: a token of any contract
type AnyToken = CommandToken<any, any, any>;

/** `run`, the refusals it meets answered as `token`'s declared errors. */
export const refusing =
  <K extends AnyToken>(token: K, run: (ctx: Ctx, args: ArgsOf<K>) => Promise<ResultOf<K>>) =>
  async (ctx: Ctx, args: ArgsOf<K>): Promise<ResultOf<K>> => {
    try {
      return await run(ctx, args);
    } catch (e) {
      if (e instanceof Refusal) fail(token as never, e.code as never, e.data as never);
      throw e;
    }
  };

/** The resource at `uri`; refused (`bad-uri`) when it names none of the workspace. */
export function resourceAt(workspace: Workspace, uri: string) {
  try {
    return workspace.resource(uri);
  } catch {
    throw new Refusal("bad-uri", { uri }, "Not a resource URI of this workspace: {uri}");
  }
}
