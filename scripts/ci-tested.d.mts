export interface CiEvent {
  name: string;
  repository: string;
  tree: string;
  headRef?: string;
  author?: string;
}
export interface PassedRun {
  path: string;
  event: string;
  headRepository?: string;
  url: string;
}
export function artifactOf(tree: string): string;
export function decide(
  event: CiEvent,
  passedRuns: (tree: string) => Promise<PassedRun[]>,
): Promise<{ test: boolean; reason: string }>;
