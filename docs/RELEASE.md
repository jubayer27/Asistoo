Asistoo is a voice assistant that runs on your own computer.

**Fixed in 0.17.1**
- When one part of a request could not be done, such as opening an app you do not have, the other parts could be done twice
- A reply written by the AI could end with your name twice

| Your computer | File |
|---|---|
| Mac with Apple chip (M1 or newer) | `mac-arm64.dmg` |
| Mac with Intel chip | `mac-x64.dmg` |
| Windows (experimental) | `windows-x64.exe` |
| Linux (experimental) | `AppImage` or `deb` |

**First start on a Mac:** the app has no paid Apple certificate. When macOS stops it, open System Settings, Privacy & Security and choose Open Anyway. Windows shows a similar warning.

**New since 0.15**
- Daily jobs by voice: news, a fuller briefing, reading and answering email, meetings
- A much smaller talk window
- An optional cloud AI with your own key, for questions that are not private

The [user guide](https://github.com/jubayer27/Asistoo/blob/main/docs/USER-GUIDE.md) explains the rest. Windows and Linux have passed automatic tests, but nobody has used them yet, so please report what breaks.
