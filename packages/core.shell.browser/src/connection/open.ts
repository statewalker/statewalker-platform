// How a page's start opens its app runtime: it is there, or it is made now, or its person may not
// open it.

/** The person may not open this page's workspace (they left, were removed, or never were in it). */
export class NoAccess extends Error {}

const statusOf = (e: unknown) => (e as { status?: number } | undefined)?.status;

/** What `describe` answers; a runtime that is not there is made by `create` first. Only somebody
 * the runtime itself refuses has no access: when it failed otherwise (it is gone, or the server
 * is in trouble), and this person may not make it, the failure is told as it is. */
export async function openRuntime<T>(
  describe: () => Promise<T>,
  create: () => Promise<void>,
): Promise<T> {
  try {
    return await describe();
  } catch (failure) {
    try {
      await create();
    } catch (e) {
      if (statusOf(e) !== 403) throw e;
      throw statusOf(failure) === 403 ? new NoAccess() : failure;
    }
    return describe();
  }
}
