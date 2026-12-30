<div align="center">

<img src="build/icon.png" width="96" alt="">

# Asistoo

**A voice assistant that runs on your own computer.**<br>
Your email, calendar, tasks, news and Mac, by voice, with a local AI. No subscription and no Asistoo account.

[![Build](https://github.com/jubayer27/Asistoo/actions/workflows/build.yml/badge.svg)](https://github.com/jubayer27/Asistoo/actions/workflows/build.yml)
[![Latest release](https://img.shields.io/github/v/release/jubayer27/Asistoo)](https://github.com/jubayer27/Asistoo/releases/latest)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-2c5f56)](LICENSE)

**[Download](https://github.com/jubayer27/Asistoo/releases/latest)** · [User guide](docs/USER-GUIDE.md) · [Ideas and questions](https://github.com/jubayer27/Asistoo/issues)

<img src="docs/images/tour.gif" width="820" alt="The Today page, the assistant, email, a pipeline and the news in Asistoo, with sample data">

</div>

## Just say it

Give it any name you like, then talk to it. A small strip in the corner shows that it is listening.

| You say | What happens |
|---|---|
| "Give me my daily brief" | Reads your meetings, tasks, email and top headlines |
| "Read the latest email" … "reply that Monday is fine" | Writes the reply, reads it to you, and sends it only after "send it" |
| "Fix a meeting with Sara tomorrow at 3" | Puts it in your calendar |
| "Remind me to call the bank on Friday and open Spotify" | Does both |
| "Research the best laptops for students" | Reads web pages and writes a short report with its sources |
| "Click send", "scroll down", "start typing" | Works in any app, without your hands (Mac) |
| "I teach physics every Monday from 9 to 11 in room B12" | Keeps your weekly schedule and tells you every morning which classes or shifts you have |
| "I spent 50 on lunch" | Keeps track of your money |

## Why another assistant?

- **Private by design.** Speech, voice and AI run on your computer, and your data is stored encrypted there.
- **It asks first.** It never sends, publishes or deletes by itself, and most things can be undone.
- **Quick.** Common commands are understood by fixed rules, without waiting for an AI.
- **One place.** Email, calendar, tasks, notes, people, pipelines, content, study, projects and money know about each other.
- **It builds pages for you.** Say "create a course tracking page with three folders and a calendar" and it is there: folders, lists, boards, tables, goals and more. For anything.
- **It learns.** Correct it once and it remembers. Teach it routines by telling it the steps.
- **Bigger AI if you want it.** Connect NVIDIA, Groq, Cerebras or OpenRouter with your own key for general questions. Fixed rules keep email, people, files and money on your computer.

<table>
<tr><td><img src="docs/images/assistant.png" alt="A conversation with the assistant"></td><td><img src="docs/images/email.png" alt="Answering an email"></td></tr>
<tr><td><img src="docs/images/board.png" alt="A pipeline of students"></td><td><img src="docs/images/cloud.png" alt="Settings for the optional cloud AI"></td></tr>
</table>

## Install

Get the file for your computer from the [latest release](https://github.com/jubayer27/Asistoo/releases/latest).

| Computer | State |
|---|---|
| Mac with Apple chip | Used every day by its maker |
| Mac with Intel chip | Built and tested automatically, not yet used by a person |
| Windows, Linux | **Experimental.** Built and tested automatically, not yet used by a person. No clicking by voice or reading of the screen. Please [report what breaks](https://github.com/jubayer27/Asistoo/issues) |

**The first start on a Mac:** the app is not signed with a paid Apple certificate, so macOS stops it once. Open **System Settings, Privacy & Security** and choose **Open Anyway**. Windows shows a similar warning. If you would rather not trust a ready-made file, [build it yourself](docs/DEVELOPMENT.md).

A setup guide then helps with the rest:

1. **Local AI (optional):** [Ollama](https://ollama.com), which is free. The guide picks a model that fits your memory, 1 to 7 GB. 16 GB of memory is comfortable, and smaller computers get a smaller model.
2. **Voice (optional):** speech models are downloaded inside the app, from 60 MB.
3. **Email and calendar (optional):** Gmail, Google Workspace or any IMAP service.

## What leaves your computer

Nothing goes to the makers of Asistoo. There are no statistics and no tracking. The app talks only to what you use: your email and calendar service, the news sites you choose, web search and weather when you allow them, the download pages of the models, and a cloud AI if you connect one. Settings lists what was sent to that AI lately.

## Honest limits

- A free AI on a laptop is slower and knows less than the big paid ones. Long requests can take 10 to 40 seconds.
- It mishears about 1 in 10 commands in our test with computer voices. Quiet rooms and good microphones help.
- The app is in English. It understands Bangla too, with more mistakes.
- It cannot finish long jobs inside other apps, such as booking a flight.

## Help it grow

Trying it on Windows or Linux and telling us what happened helps most. See [CONTRIBUTING](CONTRIBUTING.md), the [building guide](docs/DEVELOPMENT.md), the [plan](PLAN.md) and the [changes](CHANGELOG.md).

If Asistoo is useful to you, a star helps other people find it.

## Licence

[AGPL-3.0](LICENSE). You may use, study, change and share it. If you pass on a changed version, or let people use one over a network, you share its source too. For other terms, open an issue.

Built with [Electron](https://www.electronjs.org), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) and [Ollama](https://ollama.com).
