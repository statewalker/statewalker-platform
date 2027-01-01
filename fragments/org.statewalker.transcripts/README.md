# @statewalker/fragment.transcripts

Writes down what is said in a recording or a video. People start it from the menu of a sound or video file in the explorer; an assistant or an MCP client calls it as a command. The result is a new file: a text with its times, or subtitles. A speech model that the application ships hears the recording on the application's own host, so no recording is sent to anybody. The search, the wikis and the assistant read what is said in recordings too.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.transcripts/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `transcribe` | Transcribe… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `too-large`, `no-such-language`, `no-model`, `unavailable` |

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `org.statewalker.transcripts/transcriber` | workspace | any |  |
| `org.statewalker.transcripts/jobs` | workspace | any |  |
| `org.statewalker.transcripts/listener` | workspace | any |  |
| `org.statewalker.transcripts/listening` | workspace | any |  |
| `system.files/markdown` | resource | ..mp3, ..m4a, ..m4b, ..aac, ..wav, ..ogg, ..oga, ..opus, ..flac, ..mp4, ..m4v, ..mov, ..webm, ..mkv, ..mka, ..weba |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.transcripts/listen` | `true` | Listen to recordings and videos (boolean, group `search`) |

**Halves**

- Server part (its fragment instance): `look`, `start`, `hear`, `text`, `find`, `changed`, `begin`, `waits`, `turn`, `listen`, `told`, `later`, `forget`.
- Host bindings (its server part's context): `ctx.loader`, `ctx.shipped`, `ctx.workflows`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**The result**

- `transcribe` (`{ file?, format?, language?, name?, folder?, choose? }`) starts a job and answers `{ job }` at once. The job's output is `{ uri }`, the new file, or `{ nothing: true }` when nothing was said or the sound could not be read; the person is told why.
- `format` is `md` (when absent: paragraphs, each with the time it begins), `srt` or `vtt` (subtitles of two lines at most).
- The new file is beside the recording, or in `folder`: "talk.md", then "talk 2.md". No file is ever replaced, and the recording stays as it is.
- `language` is one of Whisper's 99 by its code (`en`, `de`, `ru`). When absent, it is found from the first words, for the whole recording.
- Without a file, the command takes the recording selected in the explorer. With `choose`, as the menu calls it, the person chooses in a dialog first.

**A recording as a document**

- `read-document`, the search and the wikis read a recording as any other document: in sections of about a minute, each called by the time it begins (`2:03`) and with that time as its place (`{ time: 123 }`, in seconds).
- One that is not heard yet waits, and is told as `recognizing`. A job of the application hears those that wait, one after the other, so documents are found long before. Then what reads the recording is told, and its text is there.
- A recording that a person transcribes goes first: the job stops after the piece it hears, and goes on later.
- The text is the one `transcribe` writes, and is made once. A copy is known at once, and so is a file moved elsewhere. The text in a language that a person chose takes the place of the one whose language was found.
- Music, a film without words, and a sound of an unknown type are no documents (`not-text`). One whose Worker ends three times is given up (`not-on-this-host`) until somebody transcribes it.
- The setting "Listen to recordings and videos" turns it off.

**What can be heard**

- MP3, AAC, WAV, FLAC, Ogg (Vorbis, Opus), MP4 and M4A (also those written in fragments), MOV, WebM and Matroska. The file's first bytes tell its type, not its name.
- Inside them: MP3, AAC, Opus, Vorbis, FLAC, and PCM, A-law and µ-law. Others, such as AC-3, are told as sound that can't be read.
- Files of up to 20 GB, and 12 hours of them: of a longer one, the first 12 hours are written, and the person is told.

**How well, and how fast**

- The model is OpenAI's Whisper. `base` is right about most words of clear English, and less in other languages; `small` is better and takes about three times as long.
- `base` takes about half the time the recording lasts on one core of a server (10.5 minutes of German in 5, 2.5 of Russian in 1.5).
- It makes mistakes, mostly with names, numbers and noise. It doesn't say who speaks.

**How it is heard**

- One Worker takes the sound out of the file, which it reads by ranges, a little at a time. It cuts it in the pauses into pieces of 30 seconds at most, and leaves silence out.
- Another Worker holds the model and hears one piece after the other. Neither has a binding or a network.
- What was said is kept after each piece, by the content of the file, so a job goes on where it was after a restart. The same recording in another format, or a copy of it, is not heard again.
- One recording is heard at a time in a process. The Worker with the model takes about 600 MB of memory with `base`, more than the 512 MB that applications give each loaded Worker: set `limits.memory_mb` of the Worker Loader in `wrangler.jsonc` to 1024 for `base`, and to 1536 for `small` ([the memory limit](../../docs/reference/run-time-loading.md#the-memory-limit)). Cloudflare's 128 MB are too few.

## Requires

- `@statewalker/system.files`, `@statewalker/system.workbench` and `@statewalker/system.l10n`; `@statewalker/system.jobs` shows its jobs.
- `@statewalker/fragment.ocr` (`./ranges`, `./background`): files lent to a Worker by ranges, and read in the background. `@statewalker/fragment.pdf-tools` (`./tools`): what commands that make new files share.
- `onnxruntime-web` and `@ts-audio/*` (MIT), which run in the Workers alone.
- A host with a Worker Loader: workerd, or CellB on Node, Bun and in the browser.
- The model, among the files the application ships:

  ```sh
  node fragments/org.statewalker.transcripts/scripts/ship-speech.ts apps/my-app base   # tiny, base or small
  ```

  It downloads Whisper (Apache-2.0) at one version and checks it: 57 MB for `tiny`, 93 MB for `base`, 265 MB for `small`. Where no model is shipped the explorer's menu doesn't offer the command, and it answers `no-model`.

## Use

```ts
import { Transcribe } from "@statewalker/fragment.transcripts/api";

const file = "resource://notes/interviews/keeper.m4a";
const { job } = await ctx.command(Transcribe)({ file });
await ctx.command(Transcribe)({ file, format: "srt", language: "de" });
```

An application includes it by listing `org.statewalker.transcripts` in its `Application.fragments`.

## Architecture

`src/containers/` reads the files, `src/sound.ts` makes pieces of their sound, `src/hearing.ts` and `src/whisper.ts` hear them, `src/written.ts` writes the texts. `src/listening.ts` gives a recording as a document; the job for those that wait is the one of `org.statewalker.ocr` (`./background`). `scripts/build-workers.mjs` makes the two Workers of `src/sound-worker.ts` and `src/speech-worker.ts`; run it after a change of what they use.

## Test

- `tests/sound.test.ts`: the sound of each kind of file, cuts in the pauses, silence left out, damaged files.
- `tests/hearing.test.ts`: the rules for the model's tokens and times, and the texts and subtitles written of them.
- `tests/app.test.ts`: recordings transcribed, and read as documents, on a test application with the smallest model; a Worker that ends in the middle, or always; a person's recording heard before those that wait. The model is downloaded once; `SPEECH_MODELS=<folder>` takes it from there. Inside workerd, where a test has no shipped files, only the application without a model is tried.
- `tests/contract.test.ts` and `tests/l10n.test.ts`: the contract stands alone, and every text is translated.
- The kitchen sink's scenario transcribes a recording on its hosts, and finds a word said in another by the search, when the model is shipped (`pnpm speech`).

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
