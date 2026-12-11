#!/bin/sh
# Every run, in sequence; results/*.json and results/*.log are the evidence the report quotes.
set -x
mkdir -p results
node run-workerd.mjs > results/workerd.log 2>&1
PROBES_ONLY=1 FLAGS=allow_irrevocable_stub_storage DATA=/tmp/do-active-runtime/workerd-flag node run-workerd.mjs > results/workerd-stub-storage-flag.log 2>&1 && mv results/workerd.json results/workerd-stub-storage-flag.json
node run-workerd.mjs > results/workerd.log 2>&1
node run-cellb-node.mjs > results/cellb-node.log 2>&1
RUNTIME=bun node run-cellb-node.mjs > results/cellb-bun.log 2>&1
node run-cellb-browser.mjs > results/cellb-browser.log 2>&1
echo ALL DONE
