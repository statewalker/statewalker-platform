# The AI applications with a real Claude model

A trial, not for merging: `run.sh <work folder> <out folder> [research|wiki|search|all]` fetches one commit of
statewalker-platform (main with the LLM wiki), runs the Research application and Code studio, each on CellB on
Node with its page in Chromium, its model at `MODEL_ENDPOINT` (statewalker-ai's `ai-claude-cli`,
`http://127.0.0.1:8790/v1`), and writes `research.json`, `wiki.json` (questions, answers, times, errors) and
a screenshot of each, then the chat measurement of #1188 (`search-chat.json`). A step that fails is recorded and the others go on. `ONLY=<parts of step names>`
runs some steps. It needs Node 24, pnpm, git, and Chrome or Playwright's Chromium (`CHROME=/path`).
