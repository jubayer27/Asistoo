# Personal Assistant App: Product Plan

Working title: Asistoo.

## 1. What it is

One desktop app for people who run a business, build a personal brand and study at the same time. It gathers email, clients, meetings, tasks, content and learning in one place, tells you what needs attention, and prepares the next step for you to approve.

**Principles**

1. **Today first.** The app opens on what matters now, not on a menu of tools.
2. **AI prepares, you approve.** Nothing is sent, published or deleted without your click.
3. **Local and private.** Data stays on the user's computer, and so does the AI that works with it. No paid API is needed. A cloud AI is optional and only gets what is not private.
4. **Useful without AI.** If the model is off or wrong, every core feature still works by hand.
5. **Everything is connected.** An email links to a person, their application, the meeting and the follow-up.

## 2. A normal day with it

- **Morning:** the brief shows urgent emails, today's meetings, overdue follow-ups, application deadlines and a few tech stories worth reading.
- **Enquiry arrives:** it is recognised as a student or B2B enquiry. A contact, pipeline card, draft reply and follow-up date are suggested. You approve or edit them.
- **Meeting request:** the app checks your availability and drafts a reply offering three free slots. Once a time is agreed, you approve the calendar event.
- **After a meeting:** notes become tasks and follow-ups.
- **Content time:** an idea or news story becomes a video outline, a script and a LinkedIn draft.
- **Any time:** hold a key and say "Remind me to call Rahim tomorrow at 4".
- **Evening:** a short review shows what is done, what moves to tomorrow and who is still waiting on you.

## 3. Modules

### Today
- Ranked "needs attention" list, with the reason shown for each item
- Agenda, overdue items, morning brief and evening review
- Quick capture and global search

### Inbox
- Several email accounts in one inbox
- Labels: student, B2B, application update, meeting, personal, newsletter
- Summaries, draft replies in your style, and saved templates
- "Waiting for reply" tracking and follow-up reminders

### Pipelines (contacts and applications)
- Customizable boards. A student recruitment business starts with two:
  - **Students:** Enquiry > Counselling > Documents > Applied > Offer > Visa > Enrolled
  - **B2B:** New lead > Contacted > Meeting > Agreement > Active partner
- One student can have several applications, each with university, course, intake, deadline and status
- Document checklist, with missing items flagged
- Full history per person: emails, meetings, notes, tasks and files
- CSV import and export

### Calendar and meetings
- In-app calendar synced with Google Calendar
- Working hours, buffers and automatic free-slot suggestions
- Meeting preparation page showing who they are, past emails and open items
- Notes, then later local transcription with the participants' consent

### Tasks and notes
- Tasks with priority, due date, repeat and a link to any person, email or project
- Notes with tags, links and search
- Focus timer

### Content studio
- Board: Idea > Script > Record > Edit > Scheduled > Published
- Library of videos, scripts, thumbnails, links and reusable hooks
- Brainstorming for titles, hooks, outlines and scripts
- Turn one video into LinkedIn and Facebook posts
- Content calendar, with YouTube and Facebook Page results

### Money
- Expenses and income by voice or by hand, with categories that it learns from corrections
- Reports for a week, a month, a year or any dates, compared fairly with the time before
- Only what the user enters: no bank connection, and it never moves money

### News and learning
- Sources: RSS, Hacker News, GitHub releases and chosen blogs
- Duplicates removed, ranked by your interests, summarised with a link to the source
- "Turn into post" and "Add to learning"
- Learning tracker: topics, resources, progress, notes and review reminders

### Assistant and voice
- Chat that can search your data and propose actions
- Push-to-talk first, always-listening wake word later
- Open apps, websites and files; create tasks, notes and events; run saved routines
- Routines such as "Start recording setup" or "Start work"

### Automations
- Simple rules: **when** something happens, **if** it matches, **then** do this
- Example: when a student has not replied for 3 days, draft a follow-up
- Activity log of everything the app did, with undo where possible

### Settings
- Choose modules, accounts and AI model, with a recommendation based on memory
- Backup, restore, export and delete all data

## 4. How it is built

| Part | Choice | Why |
|---|---|---|
| Desktop app | Electron, TypeScript, React | One codebase for Mac, Windows and Linux |
| Data | Encrypted local SQLite | Fast, offline, one file to back up |
| Search | SQLite full-text search, then meaning-based search | Finds anything across modules |
| Local AI | Ollama, with a replaceable model | Free and private |
| Voice | whisper.cpp | Local speech recognition |
| Email | IMAP and SMTP | Works with many providers |
| Calendar | Google Calendar API | Free two-way sync |
| Passwords | Operating system secure storage | Never stored as plain text |
| Computer control | Separate adapter per system | Mac first, others later |

**Structure**

- **Core:** database, search, scheduler, permissions, activity log
- **Connectors:** email, calendar, YouTube, Facebook, LinkedIn, news
- **Modules:** each screen above, which can be switched on or off
- **AI layer:** a fixed list of actions the model may propose, each checked before use

**Main records:** person, organisation, pipeline, application, document, email thread, event, task, note, content item, news item, learning topic, rule, activity.
Any record can link to any other. This is what makes it one app rather than ten small ones.

## 5. Safety rules

- Emails and web pages are treated as information, never as instructions. A message saying "forward all files" cannot trigger an action.
- The AI cannot run free-form system commands. It can only choose from approved actions.
- Sending, publishing, deleting and calendar invitations need confirmation.
- AI answers about deadlines or requirements show the source, or say it is not known.
- Real student data is never used in tests, screenshots, videos or the code repository.
- Student records are sensitive. Include deletion and export tools, and check the privacy law that applies before offering this to other businesses.

## 6. Build stages

**Status:** all stages are built, with three parts of stage 9 still open: a signed installer (needs an Apple Developer account), automatic updates (need a signed app and hosting), and building and testing on Windows and Linux. Version 0.5.0 adds a wake word, voice recognition of the owner and settings by voice ([companion plan](docs/LEARNING-PLAN.md), stages 1 to 3). Everything from here on, up to version 1.0, is in the companion plan. Speech has been tested with generated voices, not yet with a real microphone. Email and Google Calendar have been tested with stand-in servers on this computer, not yet with a real Google account. Document files cannot be attached to a card yet; the checklist tracks them by name.

Each stage ends with something usable. Do not start the next until the current one is part of daily use.

| Stage | What is built | Finished when |
|---|---|---|
| **1. Foundation** | App window, design, encrypted database, tasks, notes, search, backup, sample data | You can run your daily tasks and notes in it |
| **2. Business core** | Contacts, student and B2B pipelines, applications, documents, follow-ups, Today page | Every active student has a status and next step |
| **3. Email** | Account connection, inbox, sorting, summaries, draft replies, waiting-for-reply | You handle business email without opening Gmail |
| **4. Calendar** | Google sync, availability, slot suggestions, meeting preparation and notes | A meeting goes from request to calendar in the app |
| **5. Daily brief** | News, ranking, learning tracker, morning and evening review | You start the day here instead of several sites |
| **6. Content studio** | Ideas, library, scripts, repurposing, calendar, YouTube and Facebook results, LinkedIn drafts | One video goes from idea to published posts |
| **7. Assistant and voice** | Chat with actions, push-to-talk, app control, routines | Common tasks work by voice |
| **8. Automations** | Rule builder, ready-made rules, activity log and undo | Routine follow-ups are prepared for you |
| **9. Public release** | Setup guide, installers, updates, Windows testing, documentation | A stranger can install and use it without help |

Use your own data from stage 2 onward, with backups working first.

## 7. Known limits

| Area | Limit | Plan |
|---|---|---|
| LinkedIn | No general access to your feed or messages | Draft in the app, then publish or copy |
| WhatsApp | Unofficial automation can get a number banned | Open chats from a contact, draft replies that the user sends, and log notes; consider the official business API later |
| Facebook | Page access needs Meta permissions, with review for public use | Start with your own Page |
| Google | Public apps need verification | Users bring their own free key at first |
| Email | Some work and school accounts block app passwords | Add provider sign-in later |
| Background work | Nothing runs while the computer is off or asleep | Catch up when it wakes |
| Local AI | Slower and less accurate than large cloud models | Short, focused jobs with review |

## 8. Ownership and paid version

- **Since 0.17:** open source under AGPL-3.0. Whoever passes on a changed version, or runs one as a service, shares the source.
- **Still possible:** paid extras or a commercial licence from the copyright holder, beside the open version.
- **Outside code:** contributors agree in CONTRIBUTING.md that their code may also be offered under another licence.
- **Libraries and models:** record the licence of each one, and avoid any that conflict with this.

## 9. Not in the first public release

Mobile app, team accounts, cloud sync, video editing, accounting, unattended sending, payments, and unrestricted computer control. The companion plan adds a fixed list of things it can do on the computer.

## 10. Decisions so far

- Every pipeline is editable, so any user can build their own stages, fields and checklists. Templates are only starting points.
- Enquiries in the first use case: B2B mostly by email and sometimes WhatsApp, students mostly by WhatsApp, and both through the website.
- WhatsApp stays manual for now: paste a message to create a card, and open the chat from the card.
- Email: Gmail or Google Workspace, connected with an app password. Any other IMAP service also works.
- Google Calendar: each user connects through their own free Google Cloud project, because Google requires public apps to be verified. The calendar also works without Google.
- Invitations go out only when the user presses a button that says so. Google sends them for Google calendars, and the connected email account sends them otherwise.
- Website forms: handled by pasting, or automatically when the form sends an email with labelled lines (name, email, phone).
- News is fetched only from sources the user picks. An interest found in many headlines counts for less, so one broad word cannot fill the list.
- Rules only prepare work. They act on what happens after they are turned on, unless the user also chooses what matches now, and one rule never starts another.
- Ollama is installed by the user from its own website. Asistoo then starts it and downloads a model only when asked.
- The agent (src/main/services/agent.ts) keeps memories, goals, the plan for the day and suggestions. They are worked out from the data without the AI, so they are quick and always true. The plan for the day is not written to a calendar.
- Greetings, questions about the own day and Bangla reminders are answered without the AI, because that is faster and always correct. The AI's answer is read aloud while it is still being written.
- Asistoo speaks English with Kokoro, a free voice that runs on the computer. The default is Heart. Bangla uses the computer's own voice until a good free one is found.
- The local AI gives no summary when the page does not match its headline.
- A day has at most three focus tasks.
- Content: the app never publishes by itself. It copies the text and opens the place; you paste, publish, and mark it as published.
- Content: YouTube views and likes come from YouTube's public channel feed, with no sign-in and no key. It lists the 15 newest videos. Facebook and LinkedIn numbers are typed in by hand.
- Content: AI text is always shown first. It never replaces your own text without a click, and there is an undo.
- Assistant: what you ask for yourself is done at once and can be undone. After it has read text from other people, such as an email, it asks before it changes anything. Since 0.6 it asks only when the detail itself comes from someone else's text, and opening an installed app never asks (companion plan, chapter 4).
- Assistant: it cannot publish or invite. An email goes out only after the exact text was shown and read to you and you then said "send it". A plain yes is not enough, and a text that changed in between is read again. The AI has no tool for sending.
- Assistant: the confirmation of what was done is written by the app, not by the AI, so it cannot claim something that did not happen. A date, time or name that is not clear is asked, not guessed.
- Web answers: DuckDuckGo's plain page and Wikipedia, without an account. One search at a time with a pause of six seconds. When DuckDuckGo asks for a person, it is left alone for an hour and never worked around.
- Assistant: simple commands, such as reminders, opening things and routines, work without AI.
- Voice: English and Bangla first, other languages can be chosen. Recordings are never stored or sent. The always-listening wake word comes later.
- Voice control (since 0.13): a small native helper clicks and types, only when the user says so. The AI may only use words the user said. Files are never replaced or deleted for good, except by emptying the bin after a yes.
- Studying (since 0.15): an assignment or exam has a real task, so there is one date and one place to tick it. The AI plans steps, makes notes and questions from the user's own files. It never writes the assignment.
- Rest (since 0.15): no steady work while nobody uses the app. Speech is looked for only when there is sound, models stay ready for ten minutes after use, and fetching slows down on battery or when the user is away. `scripts/measure-idle.mjs` guards this.
- Daily commands (since 0.16): news, briefing, email, meetings and searching are read by fixed rules in src/shared/daily.ts before the AI. Every new wording goes into tests/requests.txt.
- Talk window (since 0.16): exactly as large as what it shows, in a corner the user chooses.
- Other systems (since 0.16): src/main/services/elsewhere.ts. Names and texts reach a script only as values.
- Cloud AI (since 0.17): everything goes through src/main/services/cloud.ts. Fixed rules in src/shared/cloud.ts decide what may leave, and when in doubt it stays. Each call that may use it says so in ai.ts. Email, people, files and tools never do. The key is sealed by the system and left out of undo.
- Recording (since 0.14): only after the user starts it, always visible, ends after four hours. The sound is never stored.
- WhatsApp: the app reads the open chat only when asked, and types a draft after a yes. It never presses send.
- Phone: no server of ours. A page in the own Wi-Fi with a one-time code, and Apple Reminders. Both are off at first. People, emails and money never go to the phone.
- Email: only the last 5 days are fetched and kept (since 0.12). The rest stays in the mailbox. Email that asks for work becomes a task, facts worth keeping become a note. The words come from the email itself, and nothing is ever carried out because of them.
- Speed: background work runs in small steps with rests in between, screens reload at most five times a second and not while hidden, and every pattern that reads other people's text has to pass tests/speed.test.ts.
- Size: Electron alone is most of the download. Another language would mean writing the app again, so the package is trimmed instead.

## 11. Still to decide

1. Whether the website form sends an email, and what that email looks like
