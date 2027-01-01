// The fragment's two halves without a host, joined as a host joins them, for tests of what goes
// between them.

import type { FilesApi } from "@statewalker/webrun-files";
import type { Lent } from "../src/halves.js";
import type { GitProject } from "../src/project.js";
import { answerLent } from "../src/repositories.js";
import { server } from "../src/server.js";

/** A project of `files`, its two halves joined as a host joins them: what goes between them is
 * cloned, an error by its message only. */
export function projectOn(files: FilesApi) {
  const changed: string[] = [];
  const lent: Lent[] = [];
  const cloned = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return structuredClone(await work);
    } catch (e) {
      throw new Error((e as Error).message);
    }
  };
  const context = {
    ask: (op: string, args: unknown[]) => cloned(answerLent(op, structuredClone(args))),
  } as unknown as Parameters<typeof server.run>[0];
  const workspace = {
    // a storage that holds its `.git` itself
    resource: (uri: string) => ({ uri, path: "", mount: { options: {} } }),
    requireFor: () => ({
      run: (operation: string, loan: Lent, input: object) => {
        lent.push(loan);
        return cloned(server.run(context, operation, loan, structuredClone(input)));
      },
    }),
    changed: (uri: string) => changed.push(uri),
  };
  const project = { name: "p", root: "resource://p", files, workspace } as unknown as GitProject;
  return { project, changed, lent };
}
