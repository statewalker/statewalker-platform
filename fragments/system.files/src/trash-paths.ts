// Where a storage keeps what was deleted (trash.ts), by the paths of its FilesApi.

import { TRASH } from "./api.js";

export const TRASH_ROOT = `/${TRASH}`;
/** Whether a path of a storage is in its trash. */
export const inTrash = (path: string) => path === TRASH_ROOT || path.startsWith(`${TRASH_ROOT}/`);
