# Asistoo

A private assistant that runs on your own computer. See [PLAN.md](PLAN.md) for the full product plan.

**Built so far**

- **Stage 1:** Today page, tasks with reminders and repeats, notes, search, encrypted storage, backup and restore
- **Stage 2:** customizable pipelines (stages, time limits, fields, checklists), people, history, follow-ups, pasted enquiries, CSV import and export
- **Stage 3:** email (Gmail, Google Workspace or any IMAP service): replies, reminders, labels, templates, website enquiries, and sorting, summaries and drafts by a local AI
- **Stage 4:** calendar (day, week, month) with optional Google Calendar sync, free-time suggestions in any time zone, email invitations, meeting preparation, notes and next steps
- **Stage 5:** news from the sources you choose, ranked by your interests and summarised by the local AI, a learning tracker with practice questions, a morning plan and an evening review
- **Stage 6:** a content studio: ideas to published posts on a board you can change, scripts, a posting calendar, a library, AI drafts in your own voice, and YouTube results
- **Stage 7:** an assistant you can type or talk to: it finds things, adds tasks, notes and events, moves people, drafts replies, opens apps and websites, and runs routines. Speech is understood on this computer
- **Stage 8:** automations: rules that prepare replies, tasks and card moves, ready-made rules, and an activity list with undo
- **Stage 9:** a setup guide on first start, local AI models downloaded from inside the app, an app icon and a Mac installer. Windows and Linux installers are configured but not yet built or tested
- **0.5.0:** hears soft voices in noise, wakes by its name, knows its owner's voice, and every setting can be changed by saying it. What comes next is in the [learning plan](docs/LEARNING-PLAN.md)

New users start with the [user guide](docs/USER-GUIDE.md).

## Run it

Needs Node.js 22 or newer.

```bash
npm install
npm run build
npm start
```

While changing the code, use `npm run dev`, which reloads as you save.

## Make an installer

```bash
npm run dist
```

This puts a `.dmg` and a `.zip` in `dist`, for the kind of computer it runs on. Make the Windows installer on Windows and the Linux one on Linux, because neither has been tested from a Mac.

**Signing.** Without a certificate, the app opens normally on the Mac that built it. On any other Mac, the person has to allow it once in System Settings, Privacy & Security. Each new build also counts as a different app, so macOS asks again for the keychain and the microphone. To avoid both, join the Apple Developer Program (paid yearly), then set `CSC_NAME` to your Developer ID. Set `APPLE_TEAM_ID`, `APPLE_ID` and `APPLE_APP_SPECIFIC_PASSWORD` as well to have Apple check the app. This path has not been tried yet.

**Updates.** There is no automatic update. Install the new version over the old one; the data stays. Automatic updates need a signed app and a place to host the files.

## Check it

| Command | What it does |
|---|---|
| `npm test` | Tests the data layer |
| `npm run build` | Checks types and builds the app |
| `npm run smoke` | Drives the built app with throwaway data, plus a mail server, a news site and a stand-in for Google on this computer. Add `SMOKE_AI=1` to include the AI features, and on a Mac `SMOKE_VOICE=/path/to/ggml-large-v3-turbo-q5_0.bin` to speak generated commands |
| `npm run smoke:agent` | Drives planning, memory, goals and settings by talking, without the AI |
| `npm run smoke:voice` | Mac only. Speaks generated sentences to the app: the name, pauses, noise and another voice. Set `SMOKE_VOICE` to the `speech` folder of an installed Asistoo |
| `npm run smoke:dist` | Opens the app from the Mac installer with throwaway data. Accepts `SMOKE_VOICE` too |

Set `ASISTOO_DATA_DIR` to run with a separate data folder, so tests never touch real data.

## Where things are

- `src/main`: database, backups, reminders, email, calendar, news, learning, local AI, the assistant, speech and the app window
- `src/preload`: the only bridge between the window and the data
- `src/renderer`: the screens
- `src/shared`: types, dates, free-time rules and the typed-task reader

To connect Google Calendar, follow the steps in Settings. They need a free Google Cloud project of your own. Without it, the calendar works on this computer only.

News comes straight from the sites you pick on the News page. Nothing is contacted until you choose some. Some sites, such as Reddit and Ars Technica, refuse automated reading of their pages, so those stories show the feed's own text or cannot be added.

The AI features need [Ollama](https://ollama.com), which each person installs themselves. The setup guide finds it, starts it and downloads a model that fits the computer's memory. Everything else works without it. Only models stored on this computer are used.

To talk to the assistant, download a speech model in Assistant, Voice. It comes from the whisper.cpp project (MIT licence) and is checked after the download. The quick model (60 MB) is downloaded with the larger ones: it recognises the language and simple requests almost at once. Answers are read aloud by Kokoro (Apache 2.0 licence, 366 MB, English), which is downloaded on the same page and runs through sherpa-onnx (Apache 2.0 licence). Without it, and for other languages, the voice of the computer is used. To correct how a name is said, add it to `KNOWN` in `src/main/services/pronounce.ts`. The shortcut ⌘⇧Space (Ctrl+Shift+Space) opens the talk window from any app. The system asks for the microphone the first time. When the app is started from a terminal, macOS asks on behalf of the terminal.

Volume, quitting apps and turning off the screen work only on a Mac so far. Quitting another app makes macOS ask for permission once.

Data is stored outside this folder, in the system's application data folder under `Asistoo`. The database key is protected by the system keychain. Never commit real data.

Copyright. All rights reserved. No licence is granted yet.
