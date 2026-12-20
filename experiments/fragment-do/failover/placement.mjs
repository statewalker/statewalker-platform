// PROTOTYPE (statewalker/statewalker-root#978): the placement function, shared by the nodes and
// the runner that checks them.
import { createHash } from "node:crypto";

/** Weighted rendezvous (highest random weight): -w / ln(u), u from SHA-256 of name and node. */
export const score = (name, node, weight = 1) => {
  const h = createHash("sha256").update(`${name}\0${node}`).digest();
  const u = (h.readUIntBE(0, 6) + 1) / (2 ** 48 + 1);
  return -weight / Math.log(u);
};

/** The serving node with the highest score for `name`; `weights` maps node → capacity. */
export const placeOn = (name, nodes, weights = {}) => {
  let best;
  let bestScore = -1;
  for (const n of nodes) {
    const s = score(name, n, weights[n] ?? 1);
    if (s > bestScore) [best, bestScore] = [n, s];
  }
  return best;
};
