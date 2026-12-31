// Both lists as the commands answer them and the change carries them: `done` only when something is
// finished.

import type { TodoList } from "./api.js";

export const listOf = (items: string[], done: string[]): TodoList => ({
  items,
  ...(done.length ? { done } : {}),
});
