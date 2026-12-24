# Plan: Asistoo as a complete virtual companion

**Status:** stages 1 to 3 are built (hearing, wake word, every setting by voice). Version 0.7.0 adds stages 4 to 8, except for what chapter 5 marks as open, 0.8.0 adds stages 9 and 10, and 0.9.0 adds stages 11 and 12. Stage 13 is not started.

## 1. The aim

You talk to Asistoo like to a capable person who works for you. It understands what you mean, does it at once, stops when you say stop, and knows your people, your habits and the way you work. It tells you what matters before you ask. Anyone can download it and make it their own.

**Four promises, in this order:**

1. **It obeys.** "Open", "stop" and "set a timer" work every time, at once, without a question.
2. **It never does something else instead.** If it cannot do what you asked, it says so.
3. **It knows you.** Corrections, habits and workflows stay.
4. **It thinks ahead.** It suggests, reminds and briefs, but never becomes a nuisance.

No paid service is needed. The AI, hearing and voice run on the computer.

## 2. What is wrong today, and why

Checked on 20 December 2026 in the code, and with the real AI model on made-up data.

| What you noticed | What was found | Fixed in |
|---|---|---|
| It asks before opening an app | **Proven.** A safety rule is much too wide. After one answer that mentions your own tasks, calendar or an email, almost every later action that the AI works out has to ask. "I want you to open Safari" opened it at once. After "What do I have tomorrow?" the same sentence asked for permission | Stage 4 |
| It never stops talking | **Clear from the code.** While it speaks, it only listens for its name. "Stop", "wait" and "OK" do nothing | Stage 4 |
| It goes on by itself | **Likely, from the code.** After an answer it listens again for a few seconds. If you started with the shortcut, it does not check whose voice it hears. Noise can become a request, which it answers, and then it listens again | Stage 4 |
| Noise disturbs it | There is no real noise removal before the words are written down, only the simple one of the browser engine | Stage 4 |
| Wrong guesses | **Proven.** It has 34 abilities, and the small AI has to choose one each time. When the right one does not exist, it takes the nearest | Stage 5 |
| No timer, research or weather | These abilities do not exist. "Search" only opens a browser tab | Stages 6 and 7 |

**The test of 28 everyday requests**

| Result | Number | Examples |
|---|---|---|
| Right | 11 | Open Chrome, open WhatsApp, "I'm feeling tired, what should I do" |
| **Did something else** | **5** | "Set a timer for 10 minutes" set the volume to 10. "Take a screenshot" and "lock my computer" turned off the screen. "Pause the music" muted the sound |
| Could not do it, or only in part | 12 | Weather, battery, "open VS Code", "open cromb" (Chrome, heard wrongly), "open Spotify and play some music" |

Many of these requests were chosen because they were likely to fail, so this is not a score for normal use. They were typed, so mistakes in hearing come on top. It is the starting point for every later stage. The five wrong actions are the most serious result, because they cost trust.

## 3. Everything a complete companion needs

✅ works now · 🟡 partly · 🆕 new. The number is the stage.

| Area | Abilities |
|---|---|
| **Listening** | ✅ wake word · ✅ soft voices and pauses · 🟡 knows your voice (4) · 🟡 words appear while you speak (0.5.1) · 🆕 noise removal (4) · 🆕 stop and interrupt at any time (4) · 🆕 English and Bangla mixed in one sentence (5) · 🆕 type what I say into any app (6) |
| **Understanding** | 🟡 "it", "that one", "the second one" (5) · 🟡 several requests in one sentence (5) · 🆕 corrects words heard wrongly (5) · 🆕 one short question when unsure (5) |
| **Everyday** | ✅ reminders · 🆕 timers, alarms, stopwatch (6) · 🆕 weather (6) · 🆕 sums, units, currencies, time in other cities (6) · 🆕 shopping and other lists (6) · 🆕 focus sessions and breaks (11) |
| **Your computer** | ✅ open and quit apps and websites · ✅ volume · 🟡 open files and folders by name (6) · 🆕 play, pause, next song (6) · 🆕 screenshot, lock, sleep, dark mode, brightness, Do Not Disturb (6) · 🆕 battery, storage, Wi-Fi (6) · 🆕 arrange windows (6) · 🆕 read or use what I copied (6) · 🆕 run my Apple Shortcuts, which can also reach smart home devices (6) |
| **Web** | 🟡 open a search (7) · 🆕 search and answer with sources (7) · 🆕 research with a written report (7) · 🆕 summarise this page (7) · 🆕 watch a page and tell me when it changes (7) |
| **Briefing** | 🟡 morning and evening review (7) · 🟡 news (7) · 🟡 briefing before a meeting (7) · 🆕 "what is new and why it matters to you" (7) |
| **Work** | ✅ students and partners · ✅ tasks, notes, calendar · 🟡 emails by voice (9) · 🟡 follow-ups (9) · 🟡 videos, posts and scripts by voice (9) · 🟡 notes after a call (9) · 🆕 read a PDF or photo and fill in the dates (9) |
| **Company** | ✅ natural English voice · 🆕 its own personality, which you choose (8) · 🆕 real conversation and brainstorming (8) · 🆕 natural Bangla voice, if a good free one passes the test (8) · 🆕 remembers birthdays and what you told it last week (8) |
| **Learning you** | 🟡 remembers facts you tell it (10) · 🆕 learns from corrections (10) · 🆕 learns skills by being told or shown (10) · 🆕 learns habits and workflows (11) |
| **Guidance** | 🟡 suggestions (11) · 🟡 goals (11) · 🆕 warns early about deadlines and forgotten people (11) · 🆕 leads you step by step through a task (11) |
| **Seeing** | 🆕 "look at my screen", "what does this error mean" (12) |
| **For everyone** | 🟡 setup guide (13) · 🆕 light mode for smaller computers (13) · 🆕 Windows tested (13) · 🆕 signed download and automatic updates (13) · 🆕 starter kits for students, freelancers and businesses (13) |

## 4. When it acts and when it asks

This replaces the old rule.

| | Examples |
|---|---|
| **Does it at once** | Open apps, files and websites. Timers, search, weather, music, volume, screenshots. Add, change or move tasks, notes, people and events. Change settings. Where something can be undone, "undo" puts it back |
| **Says it first, and goes on unless you stop it** | Something for many items at once, quitting an app |
| **Asks one short question** | Two people or apps could be meant, or a time is missing |
| **Always waits for a yes** | Send, publish, invite, delete, big changes to pipelines and rules, and web addresses that come from someone else's text |
| **Never** | Payments, passwords, creating accounts, answering security questions of the computer |

**How it stays safe without asking all the time:** today the whole conversation becomes suspicious. In future only the *detail* counts. If the app, name or address comes from your own words or your own lists, it acts. If it comes out of an email or a web page, it asks. Opening an installed app never asks.

## 5. The stages

Each stage is useful by itself. It is finished only when its test passes.

### Stages 1 to 3: hear, wake up, set up by voice ✅

Built. Results with generated voices: soft and slow speech heard completely, the name recognised 31 of 32 times in clean sound, the owner's voice accepted 80 of 80 times, and no false wake-up in 36 minutes of speech. From the last word to the action it takes 1.3 seconds on average in 0.5.1, down from 3.5.

Still open and moved into stages 4 and 5: the name in strong noise (about half or less), your own voice and microphone, Bluetooth, and asking "Nadia or Nadira?".

### Stage 4: Obey at once ✅ two parts dropped

**Built in 0.6.0.** In the app test with generated voices, five stop words each ended the speech 0.4 to 0.6 seconds after the word, its own voice did not stop it, and another voice after an answer started nothing. A fault was found on the way: the name was missed in about one of four tries after a longer silence (68 of 90 heard). It is now heard in 90 of 90.

**Tried and dropped:** both small models were measured with generated voices and made things worse or not better.

- Noise removal (GTCRN): wrong words rose from 7 to 16 of 100 in hiss and from 3 to 29 of 100 with a TV, and your voice was recognised less well.
- End of speech from the tone (Smart Turn): took 21 of 64 unfinished sentences for finished. The rules for unfinished sentences were extended instead.

**Open:** in the last test the stop words worked 19 of 20 times with generated voices. The "20 of 20" and "ten minutes of TV" below still need a test with your voice and speakers.

- **"Stop" always works.** While it speaks, it listens for "stop", "wait", "OK", "enough", "থামো" and its name. It is silent within half a second. Esc, a click and the menu bar icon do the same.
- **Interrupt with something new:** "No, tomorrow instead." It stops, listens and goes on from there.
- **It does not hear itself.** Its own voice is removed from the microphone.
- **Your voice only, always,** also after the shortcut and in the seconds after an answer. Other voices and TV do not become requests. One switch lets everyone in.
- **No endless loop.** After one sound it cannot use, it goes quiet and waits for its name.
- **Noise removal** before the words are written down.
- **Knows when you have finished,** from the tone of your voice and not only from silence.
- **Short spoken answers.** One sentence for things done, at most two or three for questions. "Tell me more" gives the rest. For simple things, a short sound instead of words, if you like.
- **The new rule from chapter 4** about acting and asking.
- **Done when:** "stop" works 20 of 20 times while it speaks through the speakers. Opening an app never asks, whatever was said before. Ten minutes of TV sound after an answer start nothing.

### Stage 5: Understand commands ✅

**Built in 0.6.0.** The test set has 350 requests in English, Bangla and mixed. 308 (88 of 100) need no AI, and none does something else. It was also used to improve the rules, so real use will be a little lower.

**Added in 0.7.0:** your own short names for apps, "the second one", "the same for Rahim", and the list of what was missing.

- **Never the nearest thing.** Before it acts, the app checks that the ability fits the words. A timer can no longer become the volume. If nothing fits, it says: "I can't do that yet. Shall I search for it?" and keeps a list of what was missing.
- **One list of abilities,** each with many ways to say it in English and Bangla. Most requests are recognised from this list at once, without the AI. The AI then only sees the few abilities that fit.
- **Repairs what it heard wrongly.** "Open cromb" becomes Chrome, because it compares by sound with your apps, people, files and routines. Short names such as VS Code are known, and you can add your own.
- **Asks one short question when it is unsure:** "Nadia Rahman or Nadira?" You answer with one word.
- **Remembers the thread:** "Move it to Friday", "the second one", "and the same for Rahim", "no, the other one".
- **Several things at once:** "Open Spotify and play some music, then remind me at six." If one part cannot be done, it says which.
- **The test set:** 300 requests in natural words, English, Bangla and mixed, with typical hearing mistakes. It runs before every new version.
- **Done when:** it does something wrong in at most 1 of 100 requests of the test set, at least 90 of 100 are right, and 70 of 100 need no AI.

### Stage 6: Everyday tools ✅

**Built in 0.6.0 and 0.7.0.** Do Not Disturb needs a shortcut that you make once, because macOS offers no other way. Windows and the play key in the browser were not tried for real yet, so as not to disturb the screen.

- **Timers, alarms, stopwatch,** several at once and with names: "Ten minutes for tea", "How long is left?", "Add five minutes". They continue after a restart and appear in the menu bar.
- **Weather** for your place or any city, also in the morning briefing: "Take an umbrella".
- **Quick answers:** sums, percentages, units, currencies, time in other cities, days until a date.
- **Music:** play, pause, next, louder, in Spotify, Apple Music and the browser where they allow it.
- **The computer:** screenshot, lock, sleep, dark mode, brightness, Do Not Disturb, battery, storage, Wi-Fi, windows side by side.
- **Files:** "Open the offer letter from Nadia", "Show my last download".
- **Clipboard:** "Read what I copied", "Translate it", "Make it a task".
- **Dictation:** "Type this", and it writes your words into the app you are using, with clean punctuation.
- **Apple Shortcuts:** "Run my Studio shortcut". Lights, devices and other apps become possible without building each one.
- **Lists:** shopping, packing, ideas.
- **Done when:** every example here works by voice, 50 requests in a row bring no wrong action, and timers are right to the second after a restart.

### Stage 7: Search, research and briefing ✅ with one limit

**Built in 0.7.0.** Answers from real pages were right in the tries made, and nothing was said where the pages had no clear answer.

**Limit:** the free search service asks for a person after several searches in a row. Asistoo then uses Wikipedia for an hour. A search service with an account would remove this limit. **Open:** the 30 test questions below, and comparing tables with more than a few pages.

- **Ask the web:** "What documents do I need for a Malaysian student visa?" It searches, reads the pages and answers in two sentences, with the sources on the screen. It says when the pages disagree or are old.
- **Research:** "Compare the five best computer science universities in Malaysia by fees and intake." It makes a list of questions, reads many pages, and writes a report with a table and a source for every fact. This runs in the background, and it tells you when it is ready.
- **Never from memory:** prices, fees, dates and rules are only given with a source. In the test it named one university twice under two names, because it answered from memory.
- **This page:** summarise it, explain it, save it, make tasks from it.
- **Watch a page:** "Tell me when the September intake opens." It looks once a day and shows what changed.
- **A briefing that matters.** Morning, evening or any time: first what needs you, then your day, weather, people waiting, and only news that touches your work, studies or goals, each with "why this matters to you". About one minute. "Skip" and "more about that" work.
- **Before a meeting:** who it is, what was said last time, what is open.
- **Done when:** in 30 test questions, every fact in the answer is really in its source, and a briefing can be followed and steered by voice only.

### Stage 8: A companion, not a machine ✅ mostly

**Built in 0.7.0.** **Open:** free Bangla voices were not tested yet, and it does not yet bring up by itself what you were looking forward to, apart from meetings and birthdays.

- **Its own character.** Choose a style (calm and formal like a butler, friendly, or short and dry), how it addresses you, and how much humour. It is its own character and not a copy of one from a film.
- **Natural conversation:** it varies its words, reacts to what you said, and picks up earlier subjects: "How did the call with the embassy go?"
- **Thinks with you:** brainstorming, pros and cons, practising an interview or a sales call, explaining a subject for your studies, quizzing you.
- **Cares in small ways:** suggests a break after long work, notices an overfull day, remembers birthdays and what you were looking forward to. It is not a doctor or therapist, and says so when it matters.
- **Voices:** more English voices to choose from. For Bangla, free voices are tested, and used only if they sound natural.
- **Remembers conversations,** not only facts: "What did we say about the new website?"
- **Done when:** you use it for a week and prefer talking to it over clicking. Only you can judge this stage.

### Stage 9: Do the daily work with you ✅

**Built in 0.8.0.** A whole sample day passed by typed requests in the real app, with mail servers of its own. It was not yet tried with your real voice, mailbox and documents. PDFs and photos are read by macOS itself, so on Windows and Linux only text files can be read so far. Scripts and posts by the local AI can contain wrong facts, and it says so.

- **Emails by voice,** one by one: "Reply yes, Tuesday works", "Later", "Next". You hear the reply, and it is sent only after you say "send it" to that exact text.
- **Follow-ups:** a daily round of students and partners without a next step, with the message ready for each one.
- **After a call:** you tell it what happened. It writes the notes, adds the tasks and moves the person to the right stage.
- **Content:** "Video ideas about studying in Malaysia", then script, titles, LinkedIn post and dates in one conversation.
- **Documents:** drop in a PDF or photo, such as an offer letter. It reads the dates and names and suggests what to add.
- **Evening:** what was done, what moves to tomorrow, and one question about anything unclear.
- **Done when:** a full sample working day, from briefing to evening review, can be done by voice, except for passwords, permissions of the computer and choosing files.

### Stage 10: Learn from mistakes, learn new skills ✅

**Built in 0.8.0.** A day you said exactly, such as Saturday, is put right but never learned as another day. The exact name of an app or person is only learned as another one when you correct it a second time, so that one slip of the tongue does no harm.

- **Corrections stay.** "No, I meant Friday" or "wrong person" fixes the last action and keeps the lesson. After an undo it asks one optional question: wrong day, wrong person, wrong action, or just changed your mind.
- **New skills by telling:** "When I say new student, create a contact, add a passport task for tomorrow and open WhatsApp."
- **By showing:** do something step by step with Asistoo, then say "Save that as a skill".
- **By noticing:** after the same steps three times, it offers to make a skill.
- Skills can have blanks (name, date, country), use every ability of the app, and can be read, changed and switched off.
- **A page "What I learned",** with where each thing came from.
- **Done when:** a corrected mistake does not come back in the same or similar words after a restart, and a five-step skill with two blanks can be taught by voice and runs correctly with new values.

### Stage 11: Know your habits, guide and recommend ✅

**Built in 0.9.0.** Measured with a made-up two weeks in `tests/stage12.test.ts`: task ends were on average 52 minutes beside the plan in the first three days and met it in the last three, and hints that were used rose from 67 to 88 percent. Real days vary more than this sample, so the true gain shows only after some weeks of use. The learned numbers and hints start empty.

- **Learns how you work:** real durations, your best hours, the order in which you usually do things, the days you overfill, and how you write.
- **Workflows:** it learns, for example, that after an offer letter you send a visa list and book a call. Next time it has both ready.
- **Guides step by step:** "Help me prepare the partner meeting." It leads, waits, checks off and remembers where you stopped.
- **Thinks ahead:** "Nadia's passport expires before the intake." "You have three calls and no break." "This student has not heard from you in nine days."
- **Recommends with a reason,** and learns from what you use or ignore.
- **Never a nuisance:** you choose quiet, normal or lively. At most a few hints a day unless it is urgent, none at night, during calls, in films or in focus time.
- **Done when:** after two weeks of sample data, day plans are measurably closer to what really happened, and most hints are used rather than dismissed.

### Stage 12: See and think better ✅

**Built in 0.9.0.** Before and after: old facts 0 → 9 of 10, several requests in one sentence 2 → 6 of 6, simple requests 4 → 5 of 5 at about the same speed (0.7 and 0.8 seconds). The fact it still misses is a name in Bangla that the AI spells in another way. Measured with `tests/score.test.ts` (`SCORE=1 OUT=file`) and the real local AI. Looking at the screen was tested with a made-up picture only, never with a real screen. **Two models:** a test of the 4b and the 9b model gave the same score (0.96), and the bigger one took up to twice as long, so it is not used by itself. You can still choose it in Settings.

- **"Look at my screen":** explain an error, read a table, help with an answer, find the button. Only when you ask. The picture stays on the computer and is not kept.
- **The right memory at the right moment:** the facts, lessons and skills that fit the question, also in Bangla.
- **Plan, do, check:** for bigger requests it makes steps, does them, looks at the result and corrects itself.
- **Two AI models:** the quick one for conversation and the bigger one for hard work. The bigger one is used only where tests show it is better.
- **A quiet daily review** while the computer is plugged in and not used: repeated problems, duplicate lessons, facts that may be out of date. Each correction also becomes a test, so an old mistake cannot return. A short weekly report shows what got better.
- **Done when:** it scores higher on the test set than before this stage, and simple requests are not slower.

### Version 0.16: Every daily job by voice ✅

**What was wrong.** 57 everyday sentences were tried. About half were not known to the app itself and went to the slow AI, or something else happened: every request for news, "give me a brief about today", checking email, fixing or cancelling a meeting, "open YouTube and play ...". Spoken "daily brief" was written down as "daily breathe". The talk window was 480 by 250 points and stood in the middle.

| Problem | What was done |
|---|---|
| News could not be asked for | Headlines by voice, news about one subject, then "open the second one", "more about the first one", "save it", "more news". Three general news sites are offered to somebody who has chosen none |
| "Brief" was misheard | The speech model gets the usual commands as an example. 29 of 32 test commands are right instead of 26, half of them soft and in noise. Words that sound like "brief" count too |
| Email | "Do I have new emails?", "read the latest email", "any emails from Rahim?", "reply to the first email saying ..." |
| Meetings | "Fix a meeting with Rahim tomorrow at 3" at once. Only a missing day or time is asked for. Cancelling asks first and can be taken back |
| Two things in one breath | "Open YouTube and play ...", "open Google and search for ...", "quit all apps" |
| The talk window was in the way | A strip of 280 by 40 points in a corner. It grows only when there is something to read. It can be dragged, and its size and corner can be changed by voice |
| Windows and Linux had no computer control | Written for both. It has not run on a real one yet; `.github/workflows/other-computers.yml` does that when it is started by hand |

**Still only on a Mac:** clicking and typing by voice, looking at the screen, reading the open web page, reading photos, and on Windows PDF files.

### Version 0.17: A big AI for what is not private ✅

- Your own key for NVIDIA, Groq, Cerebras, OpenRouter or a similar service, in the setup guide and in Settings.
- Fixed rules decide what may leave the computer. Private things stay with the local AI, also when that is slower.
- Every answer from the cloud is marked, and Settings shows what was sent.

### Stage 13: Ready for everyone

- **Download, open, talk.** The first start is a conversation of a few minutes: language, name, voice, what you do, which parts you want. Everything else can wait.
- **Starter kits:** student, freelancer, business owner, content creator, or empty. Nothing in the app assumes one business.
- **Light mode:** smaller AI and speech models for computers with 8 GB of memory, loaded only when needed. It chooses the right mode by itself and tells you what is less accurate.
- **Windows,** tested properly. Linux after that. Each ability says where it works.
- **Signed installer and automatic updates,** with a way back to the version before.
- **Easier connections:** email and Google Calendar with as few steps as the providers allow.
- **Trust:** one page shows everything that leaves the computer, with a switch for each. Clear licence, privacy text and credits.
- **More languages.**
- **Usable without voice or sight:** everything also works by typing and with a screen reader.
- **Done when:** five people who have never seen it install it and finish ten everyday tasks by voice without help.

## 6. Order

| Version | Stages | What you get |
|---|---|---|
| 0.5 ✅ | 1 to 3 | Hears you, wakes by name, can be set up by voice |
| 0.6 ✅ | **4, 5, 6** | **Obeys, understands and has the everyday tools** |
| **0.7** ✅ | **7, 8** | Researches, briefs you and feels like a companion |
| 0.8 ✅ | 9, 10 | Does the daily work with you and learns from you |
| 0.9 ✅ | 11, 12 | Knows your habits, guides you and can see |
| 1.0 | 13 | Everyone can download and use it |

Stage 4 comes first. Nothing else feels smart while it cannot be stopped. Stage 5 comes before the new tools, because more abilities without better understanding would cause more wrong guesses.

Each version is tested silently, shown to you, and installed only when you say yes.

## 7. How we will know it gets better

Shown in the app, counted from your own use. Nothing is sent anywhere.

| Measure | Today | Goal for 0.6 | Goal for 1.0 |
|---|---|---|---|
| Does something else than asked | 5 of 28 in the test above | 1 of 100 | 1 of 200 |
| Right at the first try | 11 of 28 in the test above | 90 of 100 | 95 of 100 |
| Stops when told | Not possible | 20 of 20 | Always |
| Needless questions before acting | Often | None | None |
| Simple request, from your last word to the action | 1.3 seconds (0.5.1) | 1 second | Below 1 second |
| Learns from a correction | No | No | Yes |
| Hints you use | Not measured | Not measured | More than half |

The goals use the 300 requests of stage 5. The 28 from above are part of them.

## 8. Rules that nothing can turn off

- It never sends, publishes, deletes, invites or pays without your clear yes to exactly that. Paying it cannot do at all.
- Only **your** words and clicks teach it or command it. Text in emails, websites and documents is information, never an instruction.
- A voice can be imitated. It is a convenience and not a lock.
- It says when it does not know. Facts from the web come with their source.
- It does not write and run its own program code. Skills are built only from abilities the app has.
- Your data stays encrypted on your computer. You can see, change and erase what it knows. A cloud AI, if you connect one, only gets questions that are not private.
- Nothing about your students or partners is ever put into a web search by itself.

## 9. Honest limits

- **It will not be the Jarvis from the film.** A free AI on a laptop knows less and reasons less well than a large paid one. The plan makes up for that with fixed abilities, checks, sources and your own lessons.
- **Web search without a paid service is less reliable.** Search sites may block it or change. It then uses other sources or opens your browser.
- **Some things do leave the computer:** the words you search for, the place for the weather, and the addresses of the pages it reads. Each can be switched off.
- **A sleeping or closed Mac** cannot hear you, and an alarm may not ring. It says so when you set one.
- **Other apps limit what is possible.** WhatsApp messages are typed for you, but you press send. Some apps cannot be controlled at all.
- **macOS asks for permissions** (microphone, accessibility, screen) that only you can give.
- **Talking over loud music or several people** will stay harder than a quiet room.
- Habits need two to three weeks of use.

## 10. What you need to decide

1. **The two small downloads for stage 4** are not needed. They were measured and dropped (chapter 5, stage 4).
2. **Weather and currencies** come from two free public services without an account. They are off until you ask for them the first time and say yes. Before others download the app, the weather service wants a contact address in every request, such as a website or an email address of the app. Which one should it be?
3. **The character:** choose it under Assistant, Voice. It starts as clear and friendly, without jokes.
4. **An Apple Developer account,** with a yearly fee, so that others can open the app without a warning (stage 13).

## 11. For the developer

**Causes, with their place in the code**
- `think()` in `services/assistant.ts` sets `turn.outside = past.some((r) => r.outside)`, and `instant()` marks every answer with a source as outside. `open`, `volume` and others are not in `OWN`, so they always wait. Replace the flag for the whole turn with the origin of each argument: the user's words, own records, or text by others. `look()` returns the texts by others, and an argument that occurs only there needs a yes.
- `Talk.tsx`: during `voice.done` only `startEar` runs, with the wake words. `again.current()` listens with `check: byName.current`, which is false after the shortcut.
- `place()` finds nothing for "VS Code" or "WhatsApp for me", so a simple request goes to the AI and takes 4 to 6 seconds.

**Stage 4**
- Stop words: the keyword spotter that is already there takes any words. A second stream with stop words runs only while speaking. First lower the volume, then stop when the voice is the owner's. Bangla words may need the speech model instead.
- Echo: test the echo removal of the browser engine with sound played by the app itself and by `speechSynthesis`. If it is too weak, route all speech through the same audio context or a small native helper with Apple's voice processing.
- Noise: `sherpa-onnx-node` 2.0.4 already contains `OnlineSpeechDenoiser`. Compare the words with and without it, because noise removal can also harm recognition. Use it only where it helps.
- End of turn: Smart Turn v3.2 (`smart-turn-v3.2-cpu.onnx`, 23 languages including Bengali) beside `finished()`. A table by others gives about 84% for Bengali, so silence keeps the last word there. It needs a way to run ONNX models; check which one adds least to the app.

**Stage 5**
- One registry of abilities: id, sample sentences in both languages, arguments, level (does, says, asks), undo, platforms, and a check of the words it needs. `quick()`, the AI tools, the help text, skills and the test set are all made from it.
- Order: exact patterns, then likeness to the sample sentences with the arguments taken out, then the AI with the 5 to 8 best abilities, then a question. The check runs in every case, also for what the AI chose.
- Names by sound: the lexicon of the voice gives the sounds for English words. Compare sounds, not letters.
- Baseline: the 28 requests of chapter 2 are the first part of the set. Record tools, arguments and time. One of them ("turn on dark mode") ran without the settings part.

**Stages 6 and 7**
- Timers live in the main process and the database, with the end time and not the remaining time.
- Computer: `shortcuts run`, `pmset`, `screencapture`, AppleScript with values passed as arguments. Windows gets its own part behind the same `Computer` interface.
- Weather: MET Norway allows commercial use with credit (CC BY 4.0) and needs an app name and contact in each request. Open-Meteo's free service is for non-commercial use only, so it does not fit a later paid version.
- Currencies: the open endpoint of ExchangeRate-API has taka and ringgit, is updated daily, and allows commercial conversion with a link. No redistribution.
- Web search: no free search service with a guarantee was found. Plan: a hidden page in the app that searches as a browser does, at a human pace, plus Wikipedia and the user's news sources, behind one interface so that the source can be changed. Check the terms of each search site before it is used.
- Web pages are text by others. The step that reads them has no tools, returns only text with its address, and can never start an action.

**Stages 8 to 12**
- Character is a short style text and phrase lists, not a longer system text, so that answers still start quickly.
- Learning: tables for journal (kept 90 days), lessons, skills (from `routines`) and habits, included in backup, export and delete. Clear lessons are applied in `ask()` before anything else, names and defaults in `plan()`. Others reach the AI beside the question, so that the text it has already read stays usable. `plan()` works out an action without running it, which lessons and replayed tests use.
- A turn with text by others can never create a lesson, skill or habit.
- Bangla voice: one small Apache-2.0 model with ONNX files was found, but it needs espeak-ng (GPL), and its quality is unknown. Test before promising anything.
- Seeing: `qwen3.5` 2b, 4b and 9b already accept pictures. macOS asks for the screen recording permission.

**Stage 13**
- Today the app itself uses about 0.5 GB of memory, speech 1.3 GB and the AI 3.7 GB. Light mode therefore means smaller models and not another programming language.
- `electron-builder.config.cjs` already has targets for Windows and Linux, but they have never been built or tested.

**Sources**
[Smart Turn](https://huggingface.co/pipecat-ai/smart-turn-v3) ·
[noise removal in sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/speech-enhancement/index.html) ·
[GTCRN](https://github.com/Xiaobin-Rong/gtcrn) ·
[MET Norway licence](https://api.met.no/doc/License) and [terms](https://api.met.no/doc/TermsOfService) ·
[Open-Meteo terms](https://open-meteo.com/en/terms) ·
[ExchangeRate-API open access](https://www.exchangerate-api.com/docs/free) ·
[Apple on voice processing](https://developer.apple.com/videos/play/wwdc2019/510/) ·
[Bangla voice tiny-swara](https://huggingface.co/Xeven7/tiny-swara)
