# Plan: an assistant that listens, does your daily work and learns

Status: stages 1 to 3 are built (version 0.5.0). Stages 4 to 9 are not started.

**What the tests of 0.5.0 showed, with generated voices**

| Test | Result |
|---|---|
| Soft voice in a noisy room, and long pauses | Heard from the first to the last word |
| The name in clean sound | 31 of 32 |
| The name in strong noise | Weak: about half for a soft voice, less in very loud noise |
| Woken by mistake | Never, in 36 minutes of ordinary speech at three volumes. The goal of 8 hours with film sound is not tested yet |
| Telling voices apart | 80 of 80 right, 10 of 1,200 wrong ones accepted |
| Settings | All are changeable by voice or on the list for your hands, checked by an automatic test |

**Still open from these stages:** your own voice and microphone, Bluetooth, asking "Did you say Nadia or Nadira?", learning your usual pauses, "Save this as a template", and the fixed test set of 100 requests.

## 1. The aim

You should be able to run your day by talking to Asistoo: call its name, ask for anything, and change any setting without opening a page. It should make a mistake once, not every week, learn a new job by being told or shown, and fit you better each month.

**How it can learn without a paid AI:** the AI model on your computer stays the same. What grows is what Asistoo knows around it: your corrections, your words, your skills and your habits. Asistoo stores these as records on your computer and uses them at the right moment. You can read, change or delete each one, and training a model would not give you that.

## 2. What it has now, and what is missing

| Now (0.4.0) | Missing |
|---|---|
| Listens after a click or a shortcut | Wakes up when you say its name |
| Decides what is speech by loudness alone | Hears soft voices and works in noisy rooms |
| Listens to anyone | Knows your voice |
| Voice can add, move and find things | Voice can set up every part of the app |
| Suggests the next step | Leads you through emails, follow-ups and content by voice |
| Remembers facts you tell it | Learns nothing when you undo or correct it |
| Routines: open, quit, volume, add a task, wait | Skills that use everything it can do, such as people, emails, calendar and content |
| Plans the day with guessed durations | Learns how long your work really takes |
| Suggestions you can hide | Learns which suggestions you find useful |
| Gives the AI the newest memories until the space is full | Picks the memories that matter for this question |
| Tests written by the developer | Tests made from your own corrections |

## 3. How learning works

1. **Notice.** Asistoo keeps a private journal: what you asked, what it did, and whether you kept, undid, corrected or repeated it.
2. **Understand.** A correction becomes a short lesson, such as "'the office' means Uniapply".
3. **Check.** The lesson is tried on past requests, without changing any data. If it breaks something that worked, it is not used.
4. **Use.** Clear lessons are applied by the app itself, at once and without the AI. The others reach the AI only when they fit the question, so answers stay quick.
5. **Show.** Everything learned is on one page, with where it came from and a switch to turn it off.

## 4. The stages

Each stage is useful by itself.

### Stage 1: Hear you correctly
This comes first, because everything else depends on it. What was found in the code of 0.4.0:

| Cause | What happens | Fix |
|---|---|---|
| Speech is recognised by loudness only | In a test with computer-made speech and background noise, a soft voice lost its first 2 to 3 seconds, was cut off in the middle, or was not heard at all | A small AI that knows speech from noise (voice activity detection) |
| The microphone opens only after the click | The first word can be lost | Show "listening" only when it really is, and keep the sound from just before |
| A short pause can end your sentence | You are cut off while thinking | Wait longer when the sentence sounds unfinished, and learn your usual pauses |
| The smallest speech model decides between English and Bangla | A wrong choice gives wrong words | The accurate model decides when the small one is unsure |
| Only the first 25 people are given as hints | Other names are written wrongly | Pick likely names from all your people, and compare by sound |

- When it is unsure, it asks "Did you say Nadia or Nadira?" instead of doing the wrong thing.
- **Voice setup, about two minutes:** you read a few sentences in English and Bangla. It sets the microphone level, learns your voice and shows how well it understood you.
- A microphone test in Settings, which shows what it heard and why it stopped.
- **Done when:** every sentence in the soft, noisy and slow-speaking tests is heard from its first to its last word, and you confirm it with your own voice.

### Stage 2: Always ready, with a wake word
- Say **"Hey Asistoo"** from any app, or choose your own name for it. Then speak without clicking.
- You can say it in one breath: "Hey Asistoo, what's next?" After an answer it listens a few more seconds, so you need not repeat the name.
- **Your voice only:** it compares the voice with yours. Other people, a video or a movie should not start it. One switch lets everyone in.
- You can interrupt it while it is speaking.
- **Quiet times:** "Stop listening for an hour", plus automatic silence during calls and full-screen video. It then shows its answer without speaking.
- **Privacy:** only the last few seconds are held in memory, and nothing is recorded, stored or sent. An icon always shows when it is on. Your voice profile is encrypted and can be deleted.
- Off until you turn it on. Saying its name then replaces the shortcut, which keeps working.
- **Done when:** in tests it wakes at least 19 times out of 20 at normal distance, wakes by mistake less than once in 8 hours of speech and film sound, and uses only a few percent of the processor.

### Stage 3: Set up everything by voice
Every setting gets a name that can be said, with a check, an undo and a clear answer. Examples:

| Part | You say |
|---|---|
| App | "Hide the news page", "Open at login", "Speak slower", "Change your name to Nova" |
| Calendar | "My work hours are 10 to 7, not on Friday" |
| Pipelines | "Add a stage called Visa after Offer", "Add a field for budget" |
| Email | "Make a label called Partners", "Save this as a template", "Change my signature" |
| News and learning | "Follow this site", "Add a topic called IELTS teaching" |
| Content | "Rename the stage Editing to Cutting" |
| Automations | "When a partner emails and I don't reply in two days, remind me" |

- **Guided setup by talking:** "Set up Asistoo for my business." It asks one question at a time, shows what it made, and you say yes or change it.
- "What can I change here?" and "What did you change today?" always work.
- A large change, such as a new pipeline or rule, is shown first and needs a yes.
- **What still needs your hands:** passwords and Google sign-in, permissions that macOS asks for, choosing a file, restoring a backup and erasing everything. It opens the right page and tells you what to press.
- **Done when:** every setting on every page is either changeable by voice or on this short list, checked by an automatic test. New settings cannot be added without it.

### Stage 4: Do the daily work with you
- **Morning:** "Good morning" gives a short spoken briefing, then the plan for the day.
- **Emails by voice:** it goes through them one by one: "Reply yes, Tuesday works", "Later", "Next". You hear the reply, and it is sent only after you say "send it" to that exact text.
- **Follow-ups:** a daily round of students and partners without a next step, with the message ready for each one.
- **After a meeting or call:** you tell it what happened. It writes the notes, adds the tasks and moves the person to the right stage.
- **Content:** "Video ideas about studying in Malaysia", then script, titles, LinkedIn post and the dates, in one conversation.
- **Documents:** drop in a PDF or photo, such as an offer letter. It reads the dates and names and suggests what to add.
- **Evening:** what was done, what moves to tomorrow, and one question about anything unclear.
- **Done when:** a full sample working day, from briefing to evening review, can be done by voice only, except for what stage 3 lists as needing your hands.

### Stage 5: Learn from mistakes
- The journal described above.
- "No, I meant Friday" or "Wrong person" fixes the last action and keeps the lesson.
- After an Undo, one optional question: wrong day, wrong person, wrong action, or just changed my mind. The last one teaches nothing.
- Kinds of lessons: what a word means, which action you want, a default (meetings last 30 minutes), and something never to do.
- A new **What I learned** page, beside Memory.
- **Done when:** a corrected mistake does not come back in the same or similar words, also after a restart. This includes words it heard wrongly.

### Stage 6: Learn new skills
- **By telling:** "When I say new student, create a contact, add a passport task for tomorrow and open WhatsApp."
- **By showing:** do something step by step with Asistoo, then say "Save that as a skill".
- **By noticing:** after you do the same steps three times, it offers to make a skill.
- Skills can have blanks (name, date, country), and it asks for what is missing.
- You see the steps before saving and can change them later. Today's routines become skills.
- **Done when:** a five-step skill with two blanks can be taught by voice, and it runs correctly with a new name and date.

### Stage 7: Learn your habits
- Real durations: it asks "How long did it take?" at most once a day, and plans with your numbers.
- Your best hours for each kind of work, and the days you tend to overfill.
- Suggestions you use move up, and those you ignore become rare.
- Your writing style, from the changes you make to its email and post drafts.
- **Done when:** after two weeks of sample data, day plans are measurably closer to what really happened.

### Stage 8: Think better
- **Right memory, right moment:** it chooses the facts, lessons and skills that fit the question, also in Bangla.
- **Plan, do, check:** for bigger requests it makes steps, does them, looks at the result and corrects itself once before it answers.
- **Two AI models:** the quick one (4B) for conversation, and the bigger one (9B) for hard work. Both are already on your Mac. The bigger one is used only if tests show it is really better.
- It says when it is unsure and asks one short question instead of guessing.
- **Done when:** it scores higher on the test set than 0.4.0, and simple requests are not slower.

### Stage 9: Get better every day
- A quiet daily review, only when the Mac is plugged in and you are not using it. It finds repeated problems, combines duplicate lessons, and asks about facts that may be out of date.
- Each correction also becomes a test, so an update cannot bring an old mistake back.
- A short weekly report: what it learned, where it still fails, and one skill it suggests.
- **Done when:** the review can be stopped at any moment, makes no sound, and never changes your tasks, people or emails.

## 5. Rules it can never unlearn

- It never sends or publishes by itself, and it asks before deleting. No lesson, skill or voice command can turn that off.
- Your voice is a convenience, not a lock. A recording could imitate it, so sending, deleting and large changes always need a separate yes.
- Only **your** words and clicks teach it. Text in emails, websites and messages never does, and neither do other voices, so nobody else can train your assistant.
- A direct correction counts at once. Anything it only guesses about you is asked first.
- It does not write and run its own program code. Skills are built only from actions the app already has.
- Everything stays encrypted on your computer. The journal is deleted after 90 days, and you can switch learning off or erase it all.

## 6. How we will know it gets better

Shown on the **What I learned** page, counted from your own use:

| Measure | Should go |
|---|---|
| Sentences you had to repeat | Down |
| Waking up by mistake, and not waking up | To almost none |
| Requests you undo or correct | Down |
| The same mistake happening again | To almost none |
| Requests answered without waiting for the AI | Up |
| Planned time compared with real time | Closer |
| Suggestions you use | Up |

## 7. Limits

- A small local AI will still make mistakes. This plan makes them rarer and stops repeats, but it does not give the AI the knowledge of a large paid model.
- Learning needs use. Corrections work from the first day, habits need about two to three weeks.
- The 9B model needs about 7 GB of the Mac's 16 GB of memory. It is loaded only when needed and released afterwards.
- Always listening uses some battery, and macOS shows its orange microphone dot all the time. It can be set to work only while the Mac is plugged in.
- It cannot hear you while the Mac is asleep or closed.
- No wake word is perfect. An invented name such as Asistoo may be harder to recognise than a common word, so a few names are tested first.
- Telling voices apart is less certain with a cold, from far away, or when two people sound alike.
- Two-way WhatsApp is still not possible: it types the message and you send it.
- New abilities, such as connecting a new service, still have to be built into the app.

## 8. For the developer

- **Wake word:** the installed `sherpa-onnx-node` (2.0.4) already has keyword spotting, speaker recognition and voice activity detection. Its keywords are plain text, so a new name needs no training. openWakeWord's ready-made models are for non-commercial use only, so they do not fit a later paid version.
- **Small models to download, after asking:** keyword spotting (the English GigaSpeech one is listed as Apache-2.0), speaker recognition (about 29 MB; some are CC-BY-4.0, which needs a credit) and voice activity detection. Exact files, sizes and licences are checked before they are chosen.
- **Order while listening:** speech detection, then wake word, then the speaker check, and only then Whisper. The large models stay asleep until you are talking to it.
- **Own voice:** while Asistoo speaks, its sound is removed from the microphone and the wake word is stricter, so it does not answer itself.
- **Settings by voice:** one list describes each setting (name, other names in English and Bangla, kind of value, how to read, set and undo it). The AI gets two tools, find_setting and change_setting, instead of a hundred, so its reading space of 8,192 tokens is enough. Common ones work without the AI.
- **Other voices:** a request by a voice that is not yours is marked `outside`, like text from an email.
- **Data:** new tables for journal, lessons, skills (from `routines`) and habits, added as a migration. They are part of backup, export and delete.
- **Where lessons apply:** in `ask()` before `quick()` for words and defaults, in `plan()` for names and actions. For the AI they go beside the question, not in the system text, so the text it has already read stays usable and answers start quickly.
- **Trying without changes:** `plan()` already works out an action without running it. Lesson checks and replayed tests use that.
- **Outside text:** a turn marked `outside` can never create a lesson, skill or habit.
- **Choosing memories:** first by matching words, with the trigram search already in the database. A small embedding model only if tests show it is needed; that would be a download, so the user is asked first.
- **Test set:** start with about 100 requests in English and Bangla, measured on 0.4.0 before stage 1.

## 9. Order

| Version | Stages | What you get |
|---|---|---|
| **0.5.0** | 1, 2, 3 | It hears you well, wakes by name, knows your voice and can be set up by talking |
| **0.6.0** | 4, 5, 6 | It leads you through your day, learns from corrections and learns new skills |
| **0.7.0** | 7, 8, 9 | It learns your habits, thinks better and improves every day |

Inside 0.5.0 the hearing fix comes first. A wake word on top of poor hearing would only fail more often.
