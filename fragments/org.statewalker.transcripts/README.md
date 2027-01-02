# @statewalker/fragment.transcripts

Writes down what is said in a recording or a video. People start it from the menu of a sound or video file in the explorer; an assistant or an MCP client calls it as a command. The result is a new file: a text with its times, or subtitles. A speech model that the application ships hears the recording on the application's own host, so no recording is sent to anybody, unless the workspace's owner chooses a speech service. The search, the wikis and the assistant read what is said in recordings too. Opened, a recording or a video plays, with what is said in it below.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.transcripts/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `transcribe` | Transcribe… | write | agent, mcp | `bad-uri`, `storage-unavailable`, `no-selection`, `not-found`, `not-a-folder`, `too-large`, `no-such-language`, `no-model`, `unavailable` |
| `read-phrases` | Phrases of a Recording | read |  | `bad-uri`, `storage-unavailable`, `not-found` |
| `set-service-key` | Set the Speech Service's Key… | admin |  |  |
| `forget-service-key` | Forget the Speech Service's Key | admin |  |  |

**View types**

`org.statewalker.transcripts/player`, `org.statewalker.transcripts/service-key`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.transcripts/player` | resource | ..mp3, ..m4a, ..m4b, ..aac, ..wav, ..ogg, ..oga, ..opus, ..flac, ..mp4, ..m4v, ..mov, ..webm, ..mkv, ..mka, ..weba | `editor` |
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
| `org.statewalker.transcripts/service` | `""` | Who hears recordings (choice, group `org.statewalker.transcripts/speech`) |
| `org.statewalker.transcripts/service-address` | `""` | Address (string, group `org.statewalker.transcripts/speech`) |
| `org.statewalker.transcripts/service-account` | `""` | Cloudflare account (string, group `org.statewalker.transcripts/speech`) |
| `org.statewalker.transcripts/service-model` | `""` | Model (string, group `org.statewalker.transcripts/speech`) |
| `org.statewalker.transcripts/service-search` | `false` | Also for the search (boolean, group `org.statewalker.transcripts/speech`) |

**Halves**

- Server part (its fragment instance): `look`, `start`, `hear`, `text`, `find`, `phrases`, `changed`, `begin`, `waits`, `turn`, `listen`, `told`, `later`, `forget`.
- Client half (`../client/client.tsx`): the components `RecordingPlayer`.
- Host bindings (its server part's context): `ctx.loader`, `ctx.shipped`, `ctx.workflows`.
- Assets: `player.html`, `player-worker.js`.

**Requires**

`system.files/content` (adapter), `system.l10n/api` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

**The result**

- `transcribe` (`{ file?, format?, language?, name?, folder?, choose? }`) starts a job and answers `{ job }` at once. The job's output is `{ uri }`, the new file, or `{ nothing: true }` when nothing was said or the sound could not be read; the person is told why.
- `format` is `md` (when absent: paragraphs, each with the time it begins), `srt` or `vtt` (subtitles of two lines at most).
- The new file is beside the recording, or in `folder`: "talk.md", then "talk 2.md". No file is ever replaced, and the recording stays as it is.
- `language` is one of Whisper's 99 by its code (`en`, `de`, `ru`). When absent, it is found from the first words, for the whole recording.
- Without a file, the command takes the recording selected in the explorer. With `choose`, as the menu calls it, the person chooses in a dialog first.

**The player**

- It opens sound and video files. Below the player stands what is said, phrase by phrase with the times. The phrase that is heard is marked and kept in sight. Where the person scrolled the text, it stays for a few seconds, and "Back to What Is Being Said" returns.
- A click on a phrase plays from there. With the keyboard, the arrow keys, Home and End go through the phrases, and Enter plays.
- A result of the search opens at the phrase that holds its words, and [marks them](../../docs/reference/found-text.md).
- While the recording is being heard, its phrases appear one after the other, with how much of it is done. "Write It Down Now" has it heard at once, and makes no file; "Save as a New File…" opens the dialog of `transcribe`. Both are there for people who may write.
- A file is loaded by ranges of 1 MB, as the browser's player asks for them, so a large video starts at once and can be moved through. This takes a ServiceWorker, which browsers allow over https and on localhost. Elsewhere the file is loaded whole first, up to 512 MB.
- Which files play is the browser's choice: a Matroska or an AVI file often doesn't, though what is said in it can be written down.
- Without a speech model the player plays, and no text is below it.
- `read-phrases` is the player's command: `{ file, known? }` answers `{ state, share, text, from, phrases }`, as far as the recording is heard. With `known` it leaves out the phrases the caller has.

**A recording as a document**

- `read-document`, the search and the wikis read a recording as any other document: in sections of about a minute, each called by the time it begins (`2:03`) and with that time as its place (`{ time: 123 }`, in seconds).
- One that is not heard yet waits, and is told as `recognizing`. A job of the application hears those that wait, one after the other, so documents are found long before. Then what reads the recording is told, and its text is there.
- A recording that a person transcribes goes first: the job stops after the piece it hears, and goes on later.
- The text is the one `transcribe` writes, and is made once. A copy is known at once, and so is a file moved elsewhere; one of more than 30 MB only while it keeps its date, since it may have been edited. The text in a language that a person chose takes the place of the one whose language was found.
- Music, a film without words, and a sound of an unknown type are no documents (`not-text`). One whose Worker ends three times is given up (`not-on-this-host`) until somebody transcribes it.
- The setting "Listen to recordings and videos" turns it off.

**A speech service**

- The workspace's owner can choose a service outside to hear recordings in place of our own model, in Settings, "Speech service". It is off at first. Only the owner's own settings count: nobody else who may edit the workspace can send its recordings elsewhere.
- Two kinds: any service with OpenAI's `POST <address>/audio/transcriptions` (OpenAI, Groq, or a server of your own, such as faster-whisper's), and Cloudflare Workers AI, by the account's ID.
- The settings, the dialog and the player say where the sound goes. What is sent is the sound alone, in pieces of 30 seconds at most, as WAV files of 16 kHz; never the file, its name or its picture.
- The key is kept in the owner's vault (`set-service-key`, `forget-service-key`) and goes to the service alone that was chosen when it was given: at another address it is not sent, and that service needs its own. No page, job or log has it, and a redirect is not followed.
- Recordings for the search go there only with "Also for the search". When it is off, our own model hears those, where the application ships one.
- A service that takes no more (429), or gives no answer, is asked again for about 15 minutes. Then the person is told why; what was heard is kept, and asking again goes on from there. A refused key is told at once.
- Where the application runs in the browser, the service must let pages of other sites ask it (CORS). Otherwise it is told as giving no answer.
- The result is the same as with our own model. What was heard already is not sent again. A model that gives no times (`gpt-4o-transcribe`) works, and each sentence then gets its share of the piece's time.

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
- On workerd of your own, all Workers share one thread: while our model hears, the server answers others only between its steps, and a piece of 30 seconds makes them wait about 7 seconds with `base` (CellB gives the model a thread of its own, and there nobody waits). A speech service avoids it, with "Also for the search" on.
- One recording is heard at a time in a process. The Worker with the model takes about 600 MB of memory with `base`, more than the 512 MB that applications give each loaded Worker: set `limits.memory_mb` of the Worker Loader in `wrangler.jsonc` to 1024 for `base`, and to 1536 for `small` ([the memory limit](../../docs/reference/run-time-loading.md#the-memory-limit)). Cloudflare's 128 MB are too few.

## Requires

- `@statewalker/system.files`, `@statewalker/system.workbench` and `@statewalker/system.l10n`; `@statewalker/system.jobs` shows its jobs.
- `@statewalker/fragment.ocr` (`./ranges`, `./background`): files lent to a Worker by ranges, and read in the background. `@statewalker/fragment.pdf-tools` (`./tools`): what commands that make new files share.
- `onnxruntime-web` and `@ts-audio/*` (MIT), which run in the Workers alone.
- A host with a Worker Loader: workerd, or CellB on Node, Bun and in the browser. The player needs none.
- The model, among the files the application ships (none is needed with a speech service):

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

`src/containers/` reads the files, `src/sound.ts` makes pieces of their sound, `src/hearing.ts` and `src/whisper.ts` hear them, `src/written.ts` writes the texts. `src/listening.ts` gives a recording as a document; the job for those that wait is the one of `org.statewalker.ocr` (`./background`). `src/service.ts` asks a speech service in place of the Worker with the model, and `src/way.ts` reads which one the owner chose. `scripts/build-workers.mjs` makes the two Workers of `src/sound-worker.ts` and `src/speech-worker.ts`; run it after a change of what they use.

The player (`client/`) is the browser's own `<video>`, in a frame of the page's origin (`src/assets/player.html`). The frame has a ServiceWorker (`src/assets/player-worker.js`), which answers the ranges that the browser asks for. It asks the page for each, and the page reads it as its member, with `content.range` of the client context. So no address holds anything of the session, and it is the same on a server and in the browser host, where no server has the file.

## Test

- `tests/sound.test.ts`: the sound of each kind of file, cuts in the pauses, silence left out, damaged files.
- `tests/hearing.test.ts`: the rules for the model's tokens and times, and the texts and subtitles written of them.
- `tests/app.test.ts`: recordings transcribed, and read as documents, on a test application with the smallest model; a Worker that ends in the middle, or always; a person's recording heard before those that wait. The model is downloaded once; `SPEECH_MODELS=<folder>` takes it from there. Inside workerd, where a test has no shipped files, only the application without a model is tried.
- `tests/service.test.ts`: a stand-in for a speech service on this machine: what is sent and how, answers with and without times, refusals, a limit in the middle of a recording, the key in the vault alone, and nothing sent for the search unless the owner says so.
- `tests/player.test.tsx`: the player's text in a page without media: the phrase at a time and the one a search found, the keys, what is asked of the host, and a file loaded whole where no ServiceWorker runs.
- `tests/contract.test.ts` and `tests/l10n.test.ts`: the contract stands alone, and every text is translated.
- The kitchen sink's scenario transcribes a recording on its hosts, and finds a word said in another by the search, when the model is shipped (`pnpm speech`). Its page then plays that recording from a phrase.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
