#!/bin/sh
# Experiment (a): build hello alone (v1, and a v2 with another version and default greeting),
# then load, install, upgrade, remove and unload it in a running Node host.
set -e
cd "$(dirname "$0")"
rm -rf dist hello-v2
node build-fragment.mjs ../../fragments/org.statewalker.hello dist/hello
mkdir -p hello-v2 && cp -r ../../fragments/org.statewalker.hello/src ../../fragments/org.statewalker.hello/package.json hello-v2/
sed -i 's/version: "1.0.0"/version: "1.1.0"/; s/greeting: "Hello"/greeting: "Hi"/' hello-v2/src/index.ts
node build-fragment.mjs hello-v2 dist/hello-v2
CELLB_ASYNC_HOOKS_OK=1 node node/run.mjs dist/hello dist/hello-v2
