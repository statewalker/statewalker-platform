export interface HostRun {
  app: string;
  host: string;
  dir?: string;
  package?: string;
  self?: boolean;
  script?: string;
  args?: string;
  vitest?: string;
  chromium?: boolean;
}
export const HOST_RUNS: HostRun[];
