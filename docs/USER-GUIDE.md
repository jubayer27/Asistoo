# Asistoo user guide

Asistoo keeps your work, email, calendar, content and learning in one app. Your data is stored encrypted on your own computer.

## Install on a Mac

1. Open the `.dmg` file and drag Asistoo to Applications.
2. Open Asistoo. If macOS says it cannot check the app, open System Settings, Privacy & Security, scroll down and choose **Open Anyway**. This is needed once.
3. If macOS asks for your Mac password so that Asistoo can use its keychain item, choose **Always Allow**. The key that protects your data is kept there.

## The setup guide

It opens the first time, and you can open it again from Settings. Every page can be skipped.

| Page | What you need |
|---|---|
| Start | Choose what you want to track. Each choice becomes a pipeline you can change. |
| Local AI | Ollama, a free program. The page links to it, and then downloads a model that fits your computer (1 to 7 GB). |
| Email | For Gmail: 2-Step Verification and an app password, which the page links to. For others: the IMAP and SMTP server names. |
| Calendar | Optional. Google asks for a free, one-time setup of about five steps. |
| Voice | Permission for the microphone and a speech model (60 to 574 MB). Choose the largest for Bangla. The natural voice for answers is another 366 MB and speaks English. |
| Reminders | Permission for notifications. Asistoo can only remind you while it is open. |

## Every day

- **Today** shows what is late, what is due and who waits for a reply.
- **Plan my day** and **Review my day** take about a minute each.
- **⌘K** finds anything, or adds a task such as `Call Rahim tomorrow 4pm`.
- **⌘⇧Space** opens the talk window from any app.

## Talking

- Say **Hello, what's up?** to hear about your day, or ask **What do I have tomorrow?** These answers come straight from your data, at once.
- After an answer Asistoo keeps listening for a few seconds, so you can simply go on. Turn this off in Assistant, Voice.
- Answers that need the AI take a few seconds longer. Low Power Mode makes everything noticeably slower.
- **Always ready** keeps the models loaded (about 5 GB of memory). Turn it off on a computer with little memory.

### Hey Asistoo

Off until you turn it on, under Assistant, Voice. It needs the listening models once (36 MB).

1. Turn on **Listen for "Hey Asistoo"**. A microphone in the menu bar shows that it is listening, and can pause it.
2. Press **Teach it my voice** and read five sentences in a quiet room. Other people then no longer start it.
3. Say **"Hey Asistoo, what's next?"** in one breath, or say the name, wait for the sound and then speak. You can choose another name.

- The sound is only checked in memory on this computer. Nothing is recorded or sent.
- While a video or a call keeps the screen on, answers are only shown, not spoken.
- Say **stop listening for an hour** when you want it to be deaf for a while. Say **that's all** to end a talk.
- It cuts you off? Say **wait longer when I pause**.
- In a loud room it can miss its name. Come closer or use ⌘⇧Space.

## Change anything by saying it

You can say or type these. It tells you what it changed, and **undo** takes it back. Big changes, such as removing a stage or making a rule, ask first.

| About | For example |
|---|---|
| The app | "Speak slower", "hide the news page", "open at login", "change your name to Nova" |
| Calendar | "My work hours are 10 to 7, not on Friday", "set the meeting reminder to 15 minutes" |
| Pipelines | "Add a stage called Interview after Documents", "add a date field called Passport expiry to Students", "rename the stage Offer to Offer received" |
| Email | "Add a label called Partners", "set my signature to Best regards" |
| News, content, learning | "Show me more news about visas", "rename the content stage Edit to Cutting", "add a learning topic called Node" |
| Automations | "When a student stays in Documents for five days, remind me to call them" |

- **Set me up** asks a few short questions, one after another. Say "skip" or "stop" at any time.
- **What can I change?** and **What did you change today?** always work. Ask "what are my work hours?" to hear a setting.
- The common sentences work at once. Anything else, also in Bangla, is worked out by the local AI and takes a few seconds.
- Passwords, sign-ins, permissions, choosing files, backups and erasing everything need your own hands. It opens the right page.

## Your agent

- **Suggested next** on Today shows what is worth doing now: people without a next step, emails waiting for an answer, meetings to prepare, plans that slipped. One click does it. The cross hides it until tomorrow.
- **Plan my day** puts your tasks and emails into the free time around your meetings. It stays inside Asistoo and is never written to your calendar. Plan again whenever the day changes, or say "plan tomorrow".
- **What should I do now?** tells you the one next thing. **Prepare me for my next meeting** gives you who it is, what is missing and what was said last time.
- **Remember that ...** keeps a fact for good. You can read, change and delete everything it knows under Assistant, Memory.
- **I want to ... by 20 January, plan it** suggests the steps of a goal. They are added after your yes, and Tasks shows the progress.
- Say several things at once: "Remind me to call Rahim at 4 and open the calendar", or "I have to buy ink, pay the rent on Friday and email Nadia tomorrow". Then go on with "move it to Saturday" or "mark it as done".
- **Write to Rahim on WhatsApp that ...** opens WhatsApp with the message typed in. You press send.
- It never sends or publishes by itself, and asks before it deletes. Everything else has an Undo.

## Automations

A rule has three parts: **when** something happens, **only if** it matches, **then** prepare something. Start with a ready-made rule:

- **Follow up when someone goes quiet:** prepares a reply when a contact has not answered your email for 3 days.
- **Handle new website enquiries:** works when your website emails you each enquiry with lines such as `Name:` and `Email:`. It adds the person to a pipeline and prepares an answer.
- **Message a student after a week without contact:** useful for WhatsApp. Asistoo cannot read WhatsApp, so log your messages on the card for this to be right.

Rules never send, publish or delete. Prepared replies appear on Today under **Replies to check**. Everything a rule did is listed under **Activity**, where you can undo it.

## Keep your data safe

- Save a backup in Settings now and then, and keep it somewhere else than this computer. Nobody can recover a forgotten backup password.
- On a new computer, choose **I have a backup from another computer** on the first page of the guide. You connect email and Google again there.

## When something does not work

| Problem | What to do |
|---|---|
| Gmail refuses the password | Use an app password, not your normal one. Some work accounts block these, and then the administrator has to allow them. |
| No AI model is in use | Open Settings, Local AI. Start Ollama or download a model. |
| It does not hear you | Open Assistant, Voice and press **Test my microphone**. It shows what it hears and why it stopped. |
| It does not react to its name | Look at the microphone in the menu bar: it says whether it is listening, paused or needs something. If others are heard but you are not, teach it your voice again. |
| No notifications | Open the Reminders page of the guide and send a test. Then check Focus mode and the notification settings of your computer. |
| A rule does nothing | It only acts on what happens after you turned it on. Automations shows a reason in red when a rule needs attention. |
