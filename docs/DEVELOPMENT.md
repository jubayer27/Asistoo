# Building and testing Asistoo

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
| `npm run smoke:mail` | Brings in a large made-up mailbox and measures that the app stays quick |
| `npm run smoke:agent` | Drives planning, memory, goals and settings by talking, without the AI |
| `npm run smoke:voice` | Mac only. Speaks generated sentences to the app: the name, pauses, noise and another voice. Set `SMOKE_VOICE` to the `speech` folder of an installed Asistoo |
| `npm run smoke:stop` | Mac only. Checks that it can be stopped and interrupted while it speaks, and that other voices start nothing. Needs `SMOKE_VOICE` too |
| `npm run smoke:companion` | Checks web answers, briefing and character with a small web of its own. Add `AI=1` to use the local AI |
| `npm run smoke:pages` | Checks pages people describe themselves, by voice and by hand. Add `AI=1` to let the local AI design one |
| `npm run smoke:schedule` | Checks the weekly schedule: telling it by voice, the form, days off, the calendar and the briefing |
| `npm run smoke:study` | Checks courses, assignments, exams, marks and practice. Add `AI=1` to use the local AI |
| `node scripts/measure-idle.mjs` | Mac only. Measures how much of the processor the app uses while nobody uses it. `LIMIT=8` makes it fail above 8% of one core. Needs `SMOKE_VOICE` |
| `npm run smoke:more` | Mac only. Checks papers, projects, a spoken meeting, subtitles, the briefing and the page for the phone. Needs `SMOKE_VOICE`. Add `AI=1` to use the local AI |
| `npm run smoke:dist` | Opens the app from the Mac installer with throwaway data. Accepts `SMOKE_VOICE` too |

Set `ASISTOO_DATA_DIR` to run with a separate data folder, so tests never touch real data.

## Where things are

- `src/main`: database, backups, reminders, email, calendar, news, learning, local AI, the assistant, speech and the app window
- `src/preload`: the only bridge between the window and the data
- `src/renderer`: the screens
- `src/shared`: types, dates, free-time rules and the typed-task reader

To connect Google Calendar, follow the steps in Settings. They need a free Google Cloud project of your own. Without it, the calendar works on this computer only.

News comes straight from the sites you pick on the News page. Nothing is contacted until you choose some. Some sites, such as Reddit and Ars Technica, refuse automated reading of their pages, so those stories show the feed's own text or cannot be added.

The AI features need [Ollama](https://ollama.com), which each person installs themselves. The setup guide finds it, starts it and downloads a model that fits the computer's memory. Everything else works without it. Private work only uses models stored on this computer. A cloud AI is used for general questions and public web pages only when the user has connected one.

To talk to the assistant, download a speech model in Assistant, Voice. It comes from the whisper.cpp project (MIT licence) and is checked after the download. The quick model (60 MB) is downloaded with the larger ones: it recognises the language and simple requests almost at once. Answers are read aloud by Kokoro (Apache 2.0 licence, 366 MB, English), which is downloaded on the same page and runs through sherpa-onnx (Apache 2.0 licence). Without it, and for other languages, the voice of the computer is used. To correct how a name is said, add it to `KNOWN` in `src/main/services/pronounce.ts`. The shortcut ⌘⇧Space (Ctrl+Shift+Space) opens the talk window from any app. The system asks for the microphone the first time. When the app is started from a terminal, macOS asks on behalf of the terminal.

On Windows and Linux, volume, apps, the screen, music, screenshots and the bin have their own code, which has not been tried on real computers yet. GitHub tests and packages the app on Windows, Linux and both kinds of Mac after every push (`.github/workflows/build.yml`), but nobody has used it there yet. Clicking by voice, looking at the screen and reading photos work only on a Mac. On a Mac, quitting another app makes macOS ask for permission once.

Data is stored outside this folder, in the system's application data folder under `Asistoo`. The database key is protected by the system keychain. Never commit real data.

## Publish a version

1. Change the version in `package.json` and add it to `CHANGELOG.md`.
2. Push to `main` and wait until the build is green.
3. Push a tag with the same number, such as `v0.17.0`. GitHub builds the installers and publishes the release.
