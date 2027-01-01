#!/usr/bin/env bash
# Runs the Research application and the LLM wiki of Code studio against an OpenAI-compatible endpoint
# (statewalker-ai's ai-claude-cli) and writes answers and screenshots.
#   run.sh <empty work folder> <out folder> [research|wiki|search|case|all]
# MODEL_ENDPOINT (http://127.0.0.1:8790/v1), MODEL (sonnet), REPO (the public repository).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$1; out=$2; what=${3:-all}
repo=${REPO:-https://github.com/statewalker/statewalker-platform}
export MODEL_ENDPOINT=${MODEL_ENDPOINT:-http://127.0.0.1:8790/v1} MODEL=${MODEL:-sonnet} DOCUMENTS="$here/documents"
mkdir -p "$work" "$out"
work=$(cd "$work" && pwd)
export OUT; OUT=$(cd "$out" && pwd)
# the code under trial: main with the checks that see how a document begins (PR 1130)
COMMIT=${COMMIT:-90112876aa0164b67d1ff0e6dbce471435e95f8d}
at="$work/platform"
if [ ! -f "$at/.built" ]; then
  [ -d "$at/.git" ] || git init -q "$at"
  git -C "$at" fetch -q --depth 1 "$repo" "$COMMIT"
  git -C "$at" checkout -q FETCH_HEAD
  (cd "$at" && pnpm install --frozen-lockfile \
    && pnpm --filter "@statewalker/research.app^..." --filter "@statewalker/code-studio.app^..." --filter "@statewalker/chat.app^..." --filter "@statewalker/kitchen-sink.app^..." run build) > "$OUT/build.log" 2>&1
  touch "$at/.built"
fi
app() { # <app folder> <script>
  mkdir -p "$at/apps/$1/real"
  cp "$here"/scripts/*.ts "$at/apps/$1/real/"
  (cd "$at/apps/$1" && node "real/$2.ts" 2>&1 | tee "$OUT/$2.log")
}
case $what in research|all) app research research ;; esac
case $what in wiki|all) app code-studio wiki ;; esac
# the chat measurement of statewalker-root#1188, last: eight questions, one of each kind
case $what in search|all)
  (cd "$at/apps/chat" && env -u ONLY EACH=1 OUT="$OUT/search-chat.json" node tests/questions/run.ts chat 2>&1 | tee "$OUT/search-chat.log") ;; esac
# the use case of statewalker-platform#911 whose goal was corrected
case $what in case|all)
  (cd "$at/apps/kitchen-sink" && node scripts/agent-cases.ts ${CASES:-D1} 2>&1 | tee "$OUT/agent-cases.log") ;; esac
