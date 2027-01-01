// What the help says of transcripts. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { Transcribe } from "./api.js";

export const transcriptsHelp: HelpContribution = {
  topics: [
    {
      id: "transcripts",
      group: "files",
      title: "Write down what is said in a recording",
      text: `The menu of a recording or a video in the explorer has **Transcribe…**. It writes what is said as a new file beside it: a text with the times, or subtitles for a video player (SRT) or a web page (WebVTT). The recording stays as it is.

It is done on this application's own host, and the recording is sent to nobody, unless the workspace's owner chose a speech service in the settings: then the dialog says where the sound goes. It takes about half the time the recording lasts. You can go on working, and are told when the text is there. The Activity panel shows how far it is, and can cancel it.

Open a recording or a video to play it. What is said stands under it, and what you hear is marked. A click on another phrase plays from there. With the keyboard, the arrows go through the text and Enter plays.

The language is found out from the first words. Choose it yourself when several are spoken, or when the first words are in another one.

MP3, M4A, AAC, WAV, Ogg, Opus and FLAC recordings can be heard, and MP4, MOV, WebM and Matroska videos.

A machine makes mistakes, mostly with names, numbers and noise, and it doesn't say who speaks. Listen again to what matters.

The search finds what is said too, and the assistant can read it, with the times: recordings and videos are heard for that in the background, one after the other. What you transcribe yourself comes first. It can be turned off in the settings, under "Search".

The assistant can do the same: "transcribe the interview", "make subtitles for this video".`,
      keywords: [
        "transcript",
        "speech",
        "voice",
        "audio",
        "video",
        "recording",
        "meeting",
        "subtitles",
        "captions",
        "srt",
        "vtt",
      ],
      commands: [Transcribe.id],
    },
  ],
};
