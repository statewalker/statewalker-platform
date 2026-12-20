# Experiment: rebalancing and failover of fragment instances

PROTOTYPE, not for merging (statewalker/statewalker-root#978). It extends `../cluster.mjs`:
nodes share one RustFS bucket, and each fragment instance (a FragmentDO object: its supervisor's
database with the keyed-instance registry and the alarm, plus its facet's SQLite database) lives
in the bucket in workerd's format. Storage, leases, claims and fencing are **CellB's own
`workerdBucket`** (`@statewalker/cellb`, cellb.dev `packages/cellb/src/bucket/workerd-cells.ts`),
unchanged. The prototype adds what #978 asks to design, in the node, not in CellB or workerd:

- **placement**: weighted rendezvous hashing of the object's name over the serving nodes
  (`placement.mjs`), instead of "the node the first call entered";
- **draining**: an owner that is no longer an object's target finishes its calls in flight,
  releases the object (CellB's clean-stop release), wakes it on its target, and sends the calls
  that waited there; a SIGTERM drains every object, then the lease;
- **fast failure detection**: each node holds a stream to every peer (`/events`). When the peer's
  kernel closes it (the process died), a survivor **fences the dead node's record**: a conditional
  write that expires it. The objects it led can then be claimed at once instead of after the
  20 s lease. A silent stream (a paused or partitioned peer) is fenced the same way only with
  `FENCE_ON_SILENCE=1`. A node fences others only while its own record is live and its own loop
  did not stall. A node that finds its own record fenced drops its objects and exits;
- **notifications and links** (`links.mjs`): the app runtime's link layer keeps the adapters'
  proxies per instance through `WeakRef` (a `FinalizationRegistry` only cleans the registry). The
  nodes' `moved` and `down` events, and the end of the runtime's own stream to a node, invalidate
  the links concerned and tell their adapters. A call that fails re-resolves the owner and is
  retried once if it is safe: a read, or a write with a call id that the instance stores with its
  effect;
- **alarms**: workerd's bucket alarm index (through `workerdBucket`). Survivors adopt a dead
  node's entries and wake the objects whose alarms are due.

`weblocks.mjs` measures Web Locks as "host down" notifications in Chromium (tabs, workers, 1,000
object locks, another origin).

## Use

```sh
cd experiments/fragment-do
node cluster.mjs cellb --pairs 60 --codes 4   # once: downloads RustFS to .data/rustfs/ (or RUSTFS_BIN)
node failover/failover.mjs all                # or rebalance, failover, fencing, alarms
node failover/failover.mjs fencing --rounds 5
node failover/weblocks.mjs
node cluster.mjs cellb --lease-ttl 5000       # real CellB nodes with a shorter lease (baseline)
```

`VERBOSE=1` prints the nodes' logs. Results go to `../results/failover-*.{txt,json}` and
`../results/weblocks.{txt,json}`.

## Test

`failover.mjs fencing` is the safety test. Writers append unique values (with call ids) through
the link layer while nodes are SIGKILLed, and while nodes are SIGSTOPped with calls in flight and
resumed 4 s later (zombies). It reads every instance at the end and fails the claim if any
acknowledged value, including those the zombie acknowledged after it resumed, is missing or was
applied twice. `failover.mjs` ends with `DONE` or `RUN FAILED`.

## Layer

None. An experiment over `@statewalker/cellb` (its bucket module only) and
`@sqlite.org/sqlite-wasm`. No core package changes.
