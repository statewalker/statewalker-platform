// The texts of the Jobs views (their `labels`, in the interface language) and of the starter's
// notification, in English: every other language is in the sidecar (system.jobs.l10n).

export const TEXTS: Record<string, string> = {
  "view.title": "Jobs",
  "view.refresh": "Refresh",
  "view.empty": "No jobs yet.",
  "jobs.title": "Title",
  "jobs.status": "Status",
  "jobs.progress": "Progress",
  "jobs.started": "Started",
  "jobs.starter": "Started by",
  "jobs.open": "Open",
  "jobs.cancel": "Cancel",
  "jobs.agent": "by {agent}",
  "jobs.took": "took {time}",
  "jobs.today": "Today",
  "jobs.earlier": "Earlier",
  "jobs.count.running": "In progress: {count}",
  "jobs.count.waits": "Waiting for you: {count}",
  "jobs.count.none": "Nothing in progress",
  "job.log": "Log",
  "job.nolog": "Nothing logged yet.",
  "job.result": "Result",
  "job.error": "Error",
  "job.cancelling": "Cancelling…",
  "status.queued": "Queued",
  "status.running": "Running",
  "status.waiting": "Waiting",
  "status.complete": "Done",
  "status.errored": "Failed",
  "status.cancelled": "Cancelled",
  "waits.request": "Needs an answer",
  "waits.ask-user": "Needs an answer",
  "waits.approval": "Needs approval",
};

/** The question before a job is cancelled from a view. */
export const ASKED: Record<string, string> = {
  "cancel.title": "Cancel “{title}”?",
  "cancel.message": "The work stops. What it has already done stays.",
  "cancel.yes": "Cancel the job",
  "cancel.no": "Keep it",
};

/** The starter's notification when a job ends, by how it ended. */
export const ENDED: Record<string, string> = {
  "notify.complete": "Job “{title}” is done",
  "notify.outcome": "“{title}” has ended: {outcome}",
  "notify.errored": "Job “{title}” failed: {error}",
  "notify.cancelled": "Job “{title}” was cancelled",
  "notify.open": "Open",
};

/** What the files a job works on say of it (files.ts). */
export const FILES: Record<string, string> = {
  "files.working": "In progress",
  "files.open": "Show the job",
};
