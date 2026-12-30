// Every text of the Scripts view, by key, in English: its data model carries them translated
// (`labels`), and the sidecar has the other languages under the same keys.

export const TEXTS = {
  "view.title": "Scripts",
  "view.noproject":
    "No project with scripts. Turn on the kind “Scripts” of a project: each of its TypeScript files with a default export is then a script.",
  "view.empty": "No scripts yet: a script is a file with a default export.",
  "view.project": "Project",
  "host.off":
    "Scripts are off on this server. Here a script could read the server's files and its environment, its keys among them. The server's operator turns them on with STATEWALKER_SCRIPTS=on in its environment.",
  "host.none": "Scripts do not run on this host: it loads no Worker.",
  "script.run": "Run",
  "script.open": "Open the file",
  "script.input": "Input",
  "script.input.hint": "JSON, or text",
  "runs.title": "Runs",
  "runs.empty": "It has not run yet.",
  "run.stop": "Stop",
  "run.answer": "Answer",
  "run.noanswer": "No answer.",
  "run.log": "Log",
  "run.nolog": "It logged nothing.",
  "run.dropped": "Lines not kept: {count}",
  "run.interrupted": "The host stopped while it ran.",
  "state.running": "Running",
  "state.ok": "Done",
  "state.failed": "Failed",
  "state.stopped": "Stopped",
  "state.interrupted": "Interrupted",
} as const;
