#!/usr/bin/env bash
# One very long line with no newline until its end, then many short lines.
head -c 200000 /dev/zero | tr '\0' 'x'
echo
for i in $(seq 1 50); do echo "line $i"; done
