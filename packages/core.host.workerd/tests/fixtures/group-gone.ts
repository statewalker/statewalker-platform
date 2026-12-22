// What a test waits for before it starts workerd again on the same databases.

/** Resolves once the process group `pid` leads is gone. Its launcher exits first: workerd itself
 * drains what is in flight and holds its databases a second or two more, and one started on them
 * meanwhile fails with SQLITE_BUSY (statewalker-platform#229). Killed after 5 seconds. */
export async function groupGone(pid: number): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(-pid, i === 50 ? "SIGKILL" : 0);
    } catch {
      return; // gone
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("workerd did not stop");
}
