#!/usr/bin/env bash
# Runs the Research application and the LLM wiki of Code studio against an OpenAI-compatible endpoint
# (statewalker-ai's ai-claude-cli) and writes answers and screenshots.
#   run.sh <empty work folder> <out folder> [research|wiki|all]
# MODEL_ENDPOINT (http://127.0.0.1:8790/v1), MODEL (sonnet), REPO (the public repository).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$1; out=$2; what=${3:-all}
repo=${REPO:-https://github.com/statewalker/statewalker-platform}
export MODEL_ENDPOINT=${MODEL_ENDPOINT:-http://127.0.0.1:8790/v1} MODEL=${MODEL:-sonnet} DOCUMENTS="$here/documents"
mkdir -p "$work" "$out"
work=$(cd "$work" && pwd)
export OUT; OUT=$(cd "$out" && pwd)
# the code under trial, by commit
RESEARCH=f696058085ed512484a6531f7b4128950f30bd39
WIKI=21501461a5b75687c674b9375e5fd2e1eb28fd24
prepare() { # <commit> <app folder> <package>
  local at="$work/$2"
  if [ ! -d "$at/.git" ]; then
    git init -q "$at"
    git -C "$at" fetch -q --depth 1 "$repo" "$1"
    git -C "$at" checkout -q FETCH_HEAD
    (cd "$at" && pnpm install --frozen-lockfile && pnpm --filter "$3^..." run build) > "$OUT/$2-build.log" 2>&1
  fi
  mkdir -p "$at/apps/$2/real"
  cp "$here"/scripts/*.ts "$at/apps/$2/real/"
}
case $what in research|all)
  prepare $RESEARCH research @statewalker/research.app
  (cd "$work/research/apps/research" && node real/research.ts 2>&1 | tee "$OUT/research.log") ;; esac
case $what in wiki|all)
  prepare $WIKI code-studio @statewalker/code-studio.app
  (cd "$work/code-studio/apps/code-studio" && node real/wiki.ts 2>&1 | tee "$OUT/wiki.log") ;; esac
