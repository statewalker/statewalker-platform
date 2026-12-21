// What the wiki's server part tells its runtime half (server.ts, background.ts): a step of a
// re-index job asks for one wiki. Shared by both halves, so neither imports the other.

/** What the instance tells the runtime half: index wiki `wiki`, and answer step `step` of `job`. */
export interface IndexRequest {
  type: "index";
  job: string;
  step: number;
  wiki: string;
}

export const isIndexRequest = (e: unknown): e is IndexRequest =>
  (e as IndexRequest | undefined)?.type === "index" &&
  typeof (e as IndexRequest).job === "string" &&
  typeof (e as IndexRequest).wiki === "string";
