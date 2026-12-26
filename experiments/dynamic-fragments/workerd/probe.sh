#!/bin/sh
# Experiment (b), step 1: the facet questions, on workerd. Runs workerd twice over the same disk
# to see what survives a restart.
cd "$(dirname "$0")"
WORKERD=$(cd .. && node -p 'require("workerd").default')
rm -rf ../.workerd/probe && mkdir -p ../.workerd/probe
q() { echo "--- $1"; curl -s "http://127.0.0.1:8801/?$1"; echo; }
start() { $WORKERD serve probe.capnp --experimental > ../.workerd/probe.log 2>&1 & PID=$!; sleep 2; }
start
q "op=info&v=1"
q "op=info&v=1"
q "op=useEnv&v=1&env=text,helper"
q "op=useEnv&v=1&env=other"
q "op=useEnv&v=1&env=loader"
q "op=alarmProbe&v=1"
sleep 1
q "op=alarms&v=1"
q "op=useEnv&v=1&env=proxies"
q "op=nestedFacet&v=1"
echo "== new code: abort the facet, start it under v2"
q "op=abort"
q "op=info&v=2"
echo "== restart workerd over the same disk, v3"
kill $PID; wait $PID 2>/dev/null; start
q "op=info&v=3"
echo "== delete the facet: its database goes"
q "op=delete"
q "op=info&v=3"
kill $PID
cat ../.workerd/probe.log | grep -v "^$" | tail -5
