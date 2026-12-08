// Requests to the Storages view from the commands: "Add S3 Storage…" opens the settings category
// with the form open, whether the view is mounted yet or not.

export interface FormRequest {
  readonly mode: "add" | "edit";
  readonly id?: string;
}

let pending: FormRequest | undefined;
const listeners = new Set<(request: FormRequest) => void>();

/** Ask the view to open its form (now, or when it mounts). */
export function requestForm(request: FormRequest): void {
  if (listeners.size === 0) {
    pending = request;
    return;
  }
  for (const listener of [...listeners]) listener(request);
}

/** The view's listener: given a pending request at once. */
export function onFormRequest(listener: (request: FormRequest) => void): () => void {
  listeners.add(listener);
  if (pending) {
    const request = pending;
    pending = undefined;
    listener(request);
  }
  return () => listeners.delete(listener);
}
