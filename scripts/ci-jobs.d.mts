import type { HostRun } from "./ci-hosts.mjs";
export const UNIT_JOBS: number;
export const HOST_JOB_SECONDS: number;
export function nameOf(run: HostRun): string;
export function dirOf(run: HostRun): string;
export function testedPackages(): string[];
export function unitJobs(): {
  seconds: number;
  suites: { dir: string; seconds: number; shard?: string }[];
}[];
export function hostJobs(runs?: HostRun[]): { dir: string; seconds: number; runs: HostRun[] }[];
