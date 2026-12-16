#!/usr/bin/env bash
# Leaves a child behind (its output away from the job's pipes) and exits 0 at once.
sleep 30 > /dev/null 2>&1 < /dev/null &
echo "child $!"
