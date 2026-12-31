/** What the tab's worker says of a request to its edge (core.host.browser's worker.ts). */
export interface WorkerAnswer {
  status: number;
  type?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
}

/** Statuses whose answer has no body: made with one, even an empty one, a Response throws. */
const EMPTY = [204, 205, 304];

export const responseOf = ({ status, type, headers, body }: WorkerAnswer): Response =>
  new Response(EMPTY.includes(status) ? null : body, {
    status,
    headers: headers ?? (type ? { "content-type": type } : {}),
  });
