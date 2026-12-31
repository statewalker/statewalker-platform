// Whether this CI run tests the code (statewalker-platform's ci.yml, job `plan`). It does, but for:
//
//   - a push to main whose files are, to the byte, those a run of a pull request (or one started by
//     hand) already passed every check on. That run left an artifact named after the git tree it
//     tested (`tested-<tree>`, job `tested`); a run of a fork does not count;
//   - the version pull request and Dependabot's: they follow every push to main, so they are tested
//     on demand, by a run started by hand on their branch. Until then the required check `ci / ci`
//     is missing on them, so they cannot be merged.
//
// Anything unexpected (GitHub does not answer, no artifact) tests.
//
//   node scripts/ci-tested.mjs      prints the decision, as the output `test` of a CI step

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const WORKFLOW = ".github/workflows/ci.yml";

/** The name of the artifact that says a run passed on these files. */
export const artifactOf = (tree) => `tested-${tree}`;

/**
 * The decision for one event. `passedRuns` gives the runs that left the tree's artifact.
 * @param {import("./ci-tested.mjs").CiEvent} event
 * @param {(tree: string) => Promise<import("./ci-tested.mjs").PassedRun[]>} passedRuns
 */
export async function decide(event, passedRuns) {
  if (event.name === "pull_request") {
    if (event.headRef?.startsWith("changeset-release/") || event.author === "dependabot[bot]")
      return { test: false, reason: "tested on demand: start this workflow by hand on its branch" };
    return { test: true, reason: "a pull request" };
  }
  if (event.name !== "push") return { test: true, reason: "started by hand" };
  try {
    const run = (await passedRuns(event.tree)).find(
      (r) =>
        r.path === WORKFLOW &&
        (r.event === "pull_request" || r.event === "workflow_dispatch") &&
        r.headRepository === event.repository,
    );
    return run
      ? { test: false, reason: `the same files passed in ${run.url}` }
      : { test: true, reason: "no run passed on these files" };
  } catch (error) {
    return { test: true, reason: `could not ask GitHub: ${error.message}` };
  }
}

async function github(path) {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
    headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`${response.status} for ${path}`);
  return response.json();
}

async function passedRuns(tree) {
  const { artifacts } = await github(`actions/artifacts?name=${artifactOf(tree)}&per_page=20`);
  const ids = new Set(artifacts.filter((a) => !a.expired).map((a) => a.workflow_run.id));
  const runs = await Promise.all([...ids].map((id) => github(`actions/runs/${id}`)));
  return runs.map((r) => ({
    path: r.path,
    event: r.event,
    headRepository: r.head_repository?.full_name,
    url: r.html_url,
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const payload = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
  const { test, reason } = await decide(
    {
      name: process.env.GITHUB_EVENT_NAME,
      repository: process.env.GITHUB_REPOSITORY,
      headRef: payload.pull_request?.head.ref,
      author: payload.pull_request?.user.login,
      tree,
    },
    passedRuns,
  );
  console.log(`::notice::${test ? "Testing" : "Not testing"}: ${reason}`);
  appendFileSync(process.env.GITHUB_OUTPUT, `test=${test}\nartifact=${artifactOf(tree)}\n`);
}
