import type { Db } from './open'

/** Only ever add to the end of this list. Released migrations must not be edited. */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE areas (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE notes (
    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]', pinned INTEGER NOT NULL DEFAULT 0,
    area_id TEXT REFERENCES areas(id) ON DELETE SET NULL,
    is_sample INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
  );
  CREATE TABLE tasks (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, details TEXT NOT NULL DEFAULT '',
    priority INTEGER NOT NULL DEFAULT 0, due_date TEXT, due_time TEXT,
    repeat TEXT NOT NULL DEFAULT 'none',
    area_id TEXT REFERENCES areas(id) ON DELETE SET NULL,
    next_id TEXT, reminded INTEGER NOT NULL DEFAULT 0, is_sample INTEGER NOT NULL DEFAULT 0,
    completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
  );
  CREATE INDEX tasks_open ON tasks(due_date) WHERE completed_at IS NULL AND deleted_at IS NULL;

  -- Any record can point at any other. Later stages add people, emails and events here.
  CREATE TABLE links (
    from_kind TEXT NOT NULL, from_id TEXT NOT NULL, to_kind TEXT NOT NULL, to_id TEXT NOT NULL,
    PRIMARY KEY (from_kind, from_id, to_kind, to_id)
  ) WITHOUT ROWID;
  CREATE INDEX links_back ON links(to_kind, to_id);

  CREATE VIRTUAL TABLE search_index USING fts5(kind UNINDEXED, ref UNINDEXED, title, body, tokenize='trigram');

  CREATE TRIGGER tasks_ai AFTER INSERT ON tasks BEGIN
    INSERT INTO search_index(kind, ref, title, body) VALUES ('task', new.id, new.title, new.details);
  END;
  CREATE TRIGGER tasks_au AFTER UPDATE OF title, details ON tasks BEGIN
    UPDATE search_index SET title = new.title, body = new.details WHERE kind = 'task' AND ref = new.id;
  END;
  CREATE TRIGGER tasks_ad AFTER DELETE ON tasks BEGIN
    DELETE FROM search_index WHERE kind = 'task' AND ref = old.id;
    DELETE FROM links WHERE (from_kind = 'task' AND from_id = old.id) OR (to_kind = 'task' AND to_id = old.id);
  END;
  CREATE TRIGGER notes_ai AFTER INSERT ON notes BEGIN
    INSERT INTO search_index(kind, ref, title, body) VALUES ('note', new.id, new.title, new.body || ' ' || new.tags);
  END;
  CREATE TRIGGER notes_au AFTER UPDATE OF title, body, tags ON notes BEGIN
    UPDATE search_index SET title = new.title, body = new.body || ' ' || new.tags WHERE kind = 'note' AND ref = new.id;
  END;
  CREATE TRIGGER notes_ad AFTER DELETE ON notes BEGIN
    DELETE FROM search_index WHERE kind = 'note' AND ref = old.id;
    DELETE FROM links WHERE (from_kind = 'note' AND from_id = old.id) OR (to_kind = 'note' AND to_id = old.id);
  END;

  INSERT INTO areas VALUES
    ('business', 'Business', '#2f6fb0', 0), ('content', 'Content', '#b4518a', 1),
    ('learning', 'Learning', '#6a5fb5', 2), ('personal', 'Personal', '#3d8468', 3);
  `,
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE people (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, organisation TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '', phone_key TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '',
    is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
  );
  CREATE INDEX people_email ON people(lower(email)) WHERE email <> '';
  CREATE INDEX people_phone ON people(phone_key) WHERE phone_key <> '';
  CREATE TABLE pipelines (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, item_name TEXT NOT NULL, checklist TEXT NOT NULL DEFAULT '[]',
    position INTEGER NOT NULL, is_sample INTEGER NOT NULL DEFAULT 0, deleted_at TEXT
  );
  CREATE TABLE stages (
    id TEXT PRIMARY KEY, pipeline_id TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
    name TEXT NOT NULL, kind TEXT NOT NULL, limit_days INTEGER, position INTEGER NOT NULL
  );
  CREATE INDEX stages_pipeline ON stages(pipeline_id);
  CREATE TABLE fields (
    id TEXT PRIMARY KEY, pipeline_id TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
    name TEXT NOT NULL, type TEXT NOT NULL, options TEXT NOT NULL DEFAULT '[]',
    on_card INTEGER NOT NULL DEFAULT 0, remind TEXT NOT NULL DEFAULT 'off', position INTEGER NOT NULL
  );
  CREATE INDEX fields_pipeline ON fields(pipeline_id);
  CREATE TABLE cards (
    id TEXT PRIMARY KEY, pipeline_id TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE,
    stage_id TEXT NOT NULL REFERENCES stages(id), person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    stage_since TEXT NOT NULL, is_sample INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
  );
  CREATE INDEX cards_pipeline ON cards(pipeline_id);
  CREATE INDEX cards_stage ON cards(stage_id);
  CREATE INDEX cards_person ON cards(person_id);
  CREATE TABLE card_values (
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, field_id TEXT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
    value TEXT NOT NULL, PRIMARY KEY (card_id, field_id)
  ) WITHOUT ROWID;
  CREATE INDEX card_values_field ON card_values(field_id);
  CREATE TABLE card_checks (
    id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, name TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL
  );
  CREATE INDEX card_checks_card ON card_checks(card_id);
  CREATE TABLE card_log (
    id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, kind TEXT NOT NULL,
    text TEXT NOT NULL, at TEXT NOT NULL, undo TEXT
  );
  CREATE INDEX card_log_card ON card_log(card_id);

  CREATE TRIGGER people_ad AFTER DELETE ON people BEGIN
    DELETE FROM search_index WHERE kind = 'person' AND ref = old.id;
  END;
  CREATE TRIGGER cards_ad AFTER DELETE ON cards BEGIN
    DELETE FROM search_index WHERE kind = 'card' AND ref = old.id;
    DELETE FROM links WHERE (from_kind = 'card' AND from_id = old.id) OR (to_kind = 'card' AND to_id = old.id);
  END;
  `,
  `
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, signature TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '',
    imap_host TEXT NOT NULL, imap_port INTEGER NOT NULL, smtp_host TEXT NOT NULL, smtp_port INTEGER NOT NULL,
    secret BLOB, sync_from TEXT NOT NULL, last_sync TEXT, created_at TEXT NOT NULL
  );
  CREATE TABLE mail_folders (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, role TEXT NOT NULL, validity TEXT NOT NULL,
    PRIMARY KEY (account_id, role)
  ) WITHOUT ROWID;
  -- kind marks the two labels that are applied without AI: 'meeting' and 'bulk'.
  CREATE TABLE labels (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, hint TEXT NOT NULL DEFAULT '', kind TEXT,
    pipeline_id TEXT REFERENCES pipelines(id) ON DELETE SET NULL, position INTEGER NOT NULL
  );
  CREATE TABLE threads (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    subject TEXT NOT NULL DEFAULT '', contact_name TEXT NOT NULL DEFAULT '', contact_email TEXT NOT NULL DEFAULT '', snippet TEXT NOT NULL DEFAULT '',
    label_id TEXT REFERENCES labels(id) ON DELETE SET NULL, label_by TEXT, summary TEXT NOT NULL DEFAULT '',
    last_at TEXT NOT NULL DEFAULT '', last_mine INTEGER NOT NULL DEFAULT 0, unread INTEGER NOT NULL DEFAULT 0, in_inbox INTEGER NOT NULL DEFAULT 0,
    auto INTEGER NOT NULL DEFAULT 0, is_form INTEGER NOT NULL DEFAULT 0, has_files INTEGER NOT NULL DEFAULT 0, count INTEGER NOT NULL DEFAULT 0,
    handled_at TEXT NOT NULL DEFAULT '', remind_on TEXT
  );
  CREATE INDEX threads_last ON threads(last_at);
  CREATE INDEX threads_contact ON threads(contact_email);
  CREATE TABLE emails (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
    folder TEXT NOT NULL, uid INTEGER, message_id TEXT NOT NULL, refs TEXT NOT NULL DEFAULT '', mine INTEGER NOT NULL,
    from_name TEXT NOT NULL, from_email TEXT NOT NULL, reply_to TEXT NOT NULL DEFAULT '', to_list TEXT NOT NULL, cc_list TEXT NOT NULL,
    subject TEXT NOT NULL, date TEXT NOT NULL, text TEXT NOT NULL, seen INTEGER NOT NULL, auto INTEGER NOT NULL DEFAULT 0, files TEXT NOT NULL DEFAULT '[]',
    UNIQUE (account_id, folder, uid)
  );
  CREATE INDEX emails_thread ON emails(thread_id);
  CREATE INDEX emails_message ON emails(account_id, message_id);
  CREATE TABLE drafts (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, thread_id TEXT REFERENCES threads(id) ON DELETE CASCADE,
    to_text TEXT NOT NULL, cc_text TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, remind_days INTEGER, updated_at TEXT NOT NULL
  );
  CREATE TABLE templates (id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL);
  CREATE TRIGGER threads_ad AFTER DELETE ON threads BEGIN
    DELETE FROM search_index WHERE kind = 'email' AND ref = old.id;
  END;
  `,
  `
  CREATE TABLE calendar_accounts (id TEXT PRIMARY KEY, secret BLOB, last_sync TEXT, created_at TEXT NOT NULL);
  CREATE TABLE calendars (
    id TEXT PRIMARY KEY, account_id TEXT REFERENCES calendar_accounts(id) ON DELETE CASCADE, remote_id TEXT, name TEXT NOT NULL, color TEXT NOT NULL,
    writable INTEGER NOT NULL, shown INTEGER NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, is_primary INTEGER NOT NULL DEFAULT 0
  );
  -- Times are UTC, or plain days for all-day events. Events from Google arrive one row per date; local repeats are worked out when read.
  CREATE TABLE events (
    id TEXT PRIMARY KEY, calendar_id TEXT NOT NULL REFERENCES calendars(id) ON DELETE CASCADE, remote_id TEXT, series_id TEXT, ical_uid TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, all_day INTEGER NOT NULL, repeat TEXT NOT NULL DEFAULT 'none', repeat_until TEXT, skips TEXT NOT NULL DEFAULT '[]',
    location TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', video_url TEXT NOT NULL DEFAULT '', busy INTEGER NOT NULL DEFAULT 1, my_status TEXT, guests TEXT NOT NULL DEFAULT '[]',
    editable INTEGER NOT NULL DEFAULT 1, sequence INTEGER NOT NULL DEFAULT 0, invited_by TEXT, etag TEXT NOT NULL DEFAULT '', synced_at INTEGER NOT NULL DEFAULT 0,
    is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT, deleted_at TEXT
  );
  CREATE INDEX events_start ON events(calendar_id, start);
  CREATE TABLE event_notes (event_id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TRIGGER events_ad AFTER DELETE ON events WHEN old.remote_id IS NULL BEGIN
    DELETE FROM links WHERE from_kind = 'event' AND from_id = old.id;
    DELETE FROM event_notes WHERE event_id = old.id OR event_id LIKE old.id || '@%';
  END;
  `,
  `
  CREATE TABLE news_sources (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1,
    etag TEXT NOT NULL DEFAULT '', modified TEXT NOT NULL DEFAULT '', checked_at TEXT, error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
  );
  -- key is the address without tracking parts, so one page is stored once. Saved stories outlive their source.
  CREATE TABLE news_items (
    id TEXT PRIMARY KEY, source_id TEXT REFERENCES news_sources(id) ON DELETE SET NULL, source TEXT NOT NULL, key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL, url TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', tried INTEGER NOT NULL DEFAULT 0, published TEXT NOT NULL,
    points INTEGER NOT NULL DEFAULT 0, comments INTEGER NOT NULL DEFAULT 0, comments_url TEXT NOT NULL DEFAULT '', also TEXT NOT NULL DEFAULT '[]',
    saved INTEGER NOT NULL DEFAULT 0, read INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, acted_at TEXT
  );
  CREATE INDEX news_published ON news_items(published);
  CREATE INDEX news_source ON news_items(source_id);
  CREATE TABLE topics (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, goal TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', weekly_minutes INTEGER NOT NULL DEFAULT 0,
    is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
  );
  CREATE TABLE resources (id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, title TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', done_at TEXT, created_at TEXT NOT NULL);
  CREATE INDEX resources_topic ON resources(topic_id);
  CREATE TABLE recall_cards (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, front TEXT NOT NULL, back TEXT NOT NULL,
    step INTEGER NOT NULL DEFAULT 0, due TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX recall_topic ON recall_cards(topic_id);
  CREATE TABLE study_sessions (id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, day TEXT NOT NULL, minutes INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
  CREATE INDEX sessions_topic ON study_sessions(topic_id, day);
  CREATE TABLE day_plans (day TEXT PRIMARY KEY, focus TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', planned_at TEXT, reviewed_at TEXT) WITHOUT ROWID;
  `,
  `
  CREATE TABLE content_stages (id TEXT PRIMARY KEY, name TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL);
  INSERT INTO content_stages VALUES ('idea', 'Idea', 0, 0), ('script', 'Script', 0, 1), ('record', 'Record', 0, 2), ('edit', 'Edit', 0, 3), ('scheduled', 'Scheduled', 0, 4), ('published', 'Published', 1, 5);
  CREATE TABLE content_items (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, stage_id TEXT NOT NULL REFERENCES content_stages(id), format TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
    hook TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', outline TEXT NOT NULL DEFAULT '', script TEXT NOT NULL DEFAULT '', source_title TEXT NOT NULL DEFAULT '', source_url TEXT NOT NULL DEFAULT '',
    is_sample INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
  );
  CREATE TABLE content_posts (
    id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE, platform TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', day TEXT, time TEXT, reminded INTEGER NOT NULL DEFAULT 0,
    url TEXT NOT NULL DEFAULT '', published_at TEXT, views INTEGER, likes INTEGER, comments INTEGER, created_at TEXT NOT NULL
  );
  CREATE INDEX posts_item ON content_posts(item_id);
  CREATE INDEX posts_day ON content_posts(day);
  -- Either a web address or the place of a file on this computer. The file itself is not copied.
  CREATE TABLE content_files (id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE, title TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', path TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
  CREATE INDEX files_item ON content_files(item_id);
  CREATE TABLE snippets (id TEXT PRIMARY KEY, kind TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE videos (id TEXT PRIMARY KEY, title TEXT NOT NULL, published TEXT NOT NULL, views INTEGER NOT NULL, likes INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE video_days (video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE, day TEXT NOT NULL, views INTEGER NOT NULL, PRIMARY KEY (video_id, day)) WITHOUT ROWID;
  `,
  `
  -- acts holds what was done or suggested, with what is needed to undo it. outside is 1 when text written by other people was read for the answer.
  CREATE TABLE assistant_messages (id TEXT PRIMARY KEY, role TEXT NOT NULL, text TEXT NOT NULL, acts TEXT NOT NULL DEFAULT '[]', sources TEXT NOT NULL DEFAULT '[]', outside INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL);
  CREATE TABLE routines (id TEXT PRIMARY KEY, name TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL);
  CREATE TABLE places (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', path TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
  `,
  `
  -- since: only what happens after this moment starts the rule, so turning one on never sets off a flood.
  CREATE TABLE rules (id TEXT PRIMARY KEY, name TEXT NOT NULL, is_on INTEGER NOT NULL DEFAULT 1, body TEXT NOT NULL, since TEXT NOT NULL, created_at TEXT NOT NULL);
  -- What a rule has already dealt with. Rows under '*' were caused by a rule and start no other rule.
  CREATE TABLE rule_seen (rule_id TEXT NOT NULL, key TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (rule_id, key)) WITHOUT ROWID;
  CREATE TABLE rule_log (id TEXT PRIMARY KEY, rule_id TEXT NOT NULL, rule_name TEXT NOT NULL, ref TEXT, acts TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL);
  -- Set only when the user marks a conversation as done, not when a reply is sent without a reminder.
  ALTER TABLE threads ADD COLUMN closed_at TEXT NOT NULL DEFAULT '';
  `,
  `
  CREATE TABLE memories (id TEXT PRIMARY KEY, text TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE goals (id TEXT PRIMARY KEY, title TEXT NOT NULL, deadline TEXT, done_at TEXT, created_at TEXT NOT NULL);
  ALTER TABLE tasks ADD COLUMN minutes INTEGER;
  ALTER TABLE tasks ADD COLUMN goal_id TEXT;
  CREATE INDEX tasks_goal ON tasks(goal_id);
  -- The plan for a day: when to work on what. It stays in this app and is never written to a calendar.
  CREATE TABLE day_blocks (id TEXT PRIMARY KEY, day TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, kind TEXT NOT NULL, task_id TEXT, title TEXT NOT NULL, told INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX blocks_day ON day_blocks(day);
  -- Suggestions the user does not want to see until a certain day.
  CREATE TABLE hushed (key TEXT PRIMARY KEY, until TEXT NOT NULL) WITHOUT ROWID;
  `,
  `
  -- What the user taught: several requests behind a few words, and what a correction said.
  CREATE TABLE skills (id TEXT PRIMARY KEY, say TEXT NOT NULL, steps TEXT NOT NULL, is_on INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL);
  CREATE TABLE lessons (id TEXT PRIMARY KEY, kind TEXT NOT NULL, said_as TEXT NOT NULL, means TEXT NOT NULL, said TEXT NOT NULL, is_on INTEGER NOT NULL DEFAULT 1, times INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
  `,
  `
  -- What the app learned from how the user works: real lengths, kept plans, and which suggestions were used.
  CREATE TABLE work_starts (task_id TEXT PRIMARY KEY, at TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE work_times (task_id TEXT PRIMARY KEY, title TEXT NOT NULL, minutes INTEGER NOT NULL, hour INTEGER NOT NULL, day TEXT NOT NULL);
  CREATE TABLE plan_days (day TEXT PRIMARY KEY, planned INTEGER NOT NULL, done INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE day_stats (day TEXT PRIMARY KEY, asked INTEGER NOT NULL DEFAULT 0, fixed INTEGER NOT NULL DEFAULT 0, missed INTEGER NOT NULL DEFAULT 0, skills INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
  -- Every correction is also a test: what the same words have to do from now on.
  CREATE TABLE checks (said TEXT PRIMARY KEY, tool TEXT NOT NULL, args TEXT NOT NULL, at TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 1);
  -- Preparations that are done step by step, also over several days.
  CREATE TABLE guides (id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, steps TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0, done_at TEXT, updated_at TEXT NOT NULL);
  CREATE TABLE hints (id TEXT PRIMARY KEY, key TEXT NOT NULL, kind TEXT NOT NULL, how TEXT NOT NULL, at TEXT NOT NULL);
  `,
  `
  -- What was earned and spent, in whole cents.
  CREATE TABLE money (id TEXT PRIMARY KEY, day TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('in', 'out')), cents INTEGER NOT NULL CHECK (cents > 0), currency TEXT NOT NULL, category TEXT NOT NULL, chosen INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, deleted_at TEXT);
  CREATE INDEX money_day ON money(day);
  `,
  `
  -- Where each record is in the search index. Without this, every change had to look through the whole index.
  DROP TRIGGER tasks_ai; DROP TRIGGER tasks_au; DROP TRIGGER tasks_ad; DROP TRIGGER notes_ai; DROP TRIGGER notes_au; DROP TRIGGER notes_ad;
  DROP TRIGGER people_ad; DROP TRIGGER cards_ad; DROP TRIGGER threads_ad;
  CREATE TABLE search_ref (kind TEXT NOT NULL, ref TEXT NOT NULL, row INTEGER NOT NULL, PRIMARY KEY (kind, ref)) WITHOUT ROWID;
  CREATE TEMP TABLE search_old AS SELECT rowid AS row, kind, ref, title, body FROM search_index WHERE kind <> 'email';
  DROP TABLE search_index;
  CREATE VIRTUAL TABLE search_index USING fts5(kind UNINDEXED, ref UNINDEXED, title, body, tokenize='trigram');
  INSERT INTO search_index(rowid, kind, ref, title, body) SELECT row, kind, ref, title, body FROM search_old;
  INSERT OR IGNORE INTO search_ref SELECT kind, ref, row FROM search_old;
  DROP TABLE search_old;
  -- Conversations are added to the search a little later, in small steps.
  ALTER TABLE threads ADD COLUMN indexed INTEGER NOT NULL DEFAULT 0;
  -- The last message that was looked through for things to do.
  ALTER TABLE threads ADD COLUMN noted_at TEXT NOT NULL DEFAULT '';
  CREATE INDEX threads_unindexed ON threads(last_at) WHERE indexed = 0;
  CREATE TRIGGER tasks_ai AFTER INSERT ON tasks BEGIN
    INSERT INTO search_index(kind, ref, title, body) VALUES ('task', new.id, new.title, new.details);
    INSERT OR REPLACE INTO search_ref VALUES ('task', new.id, last_insert_rowid());
  END;
  CREATE TRIGGER tasks_au AFTER UPDATE OF title, details ON tasks BEGIN
    UPDATE search_index SET title = new.title, body = new.details WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'task' AND ref = new.id);
  END;
  CREATE TRIGGER tasks_ad AFTER DELETE ON tasks BEGIN
    DELETE FROM search_index WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'task' AND ref = old.id);
    DELETE FROM search_ref WHERE kind = 'task' AND ref = old.id;
    DELETE FROM links WHERE (from_kind = 'task' AND from_id = old.id) OR (to_kind = 'task' AND to_id = old.id);
  END;
  CREATE TRIGGER notes_ai AFTER INSERT ON notes BEGIN
    INSERT INTO search_index(kind, ref, title, body) VALUES ('note', new.id, new.title, new.body || ' ' || new.tags);
    INSERT OR REPLACE INTO search_ref VALUES ('note', new.id, last_insert_rowid());
  END;
  CREATE TRIGGER notes_au AFTER UPDATE OF title, body, tags ON notes BEGIN
    UPDATE search_index SET title = new.title, body = new.body || ' ' || new.tags WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'note' AND ref = new.id);
  END;
  CREATE TRIGGER notes_ad AFTER DELETE ON notes BEGIN
    DELETE FROM search_index WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'note' AND ref = old.id);
    DELETE FROM search_ref WHERE kind = 'note' AND ref = old.id;
    DELETE FROM links WHERE (from_kind = 'note' AND from_id = old.id) OR (to_kind = 'note' AND to_id = old.id);
  END;
  CREATE TRIGGER people_ad AFTER DELETE ON people BEGIN
    DELETE FROM search_index WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'person' AND ref = old.id);
    DELETE FROM search_ref WHERE kind = 'person' AND ref = old.id;
  END;
  CREATE TRIGGER cards_ad AFTER DELETE ON cards BEGIN
    DELETE FROM search_index WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'card' AND ref = old.id);
    DELETE FROM search_ref WHERE kind = 'card' AND ref = old.id;
    DELETE FROM links WHERE (from_kind = 'card' AND from_id = old.id) OR (to_kind = 'card' AND to_id = old.id);
  END;
  CREATE TRIGGER threads_ad AFTER DELETE ON threads BEGIN
    DELETE FROM search_index WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'email' AND ref = old.id);
    DELETE FROM search_ref WHERE kind = 'email' AND ref = old.id;
  END;
  `,
  // Files that belong to a task, meeting, note or person
  `
  CREATE TABLE attachments (id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX attachments_of ON attachments (kind, ref);
  CREATE TRIGGER attachments_task AFTER DELETE ON tasks BEGIN DELETE FROM attachments WHERE kind = 'task' AND ref = old.id; END;
  CREATE TRIGGER attachments_note AFTER DELETE ON notes BEGIN DELETE FROM attachments WHERE kind = 'note' AND ref = old.id; END;
  CREATE TRIGGER attachments_person AFTER DELETE ON people BEGIN DELETE FROM attachments WHERE kind = 'person' AND ref = old.id; END;
  `,
  // Projects, recorded meetings and paired phones
  `
  CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', done_at TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE project_parts (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, name TEXT NOT NULL, need INTEGER NOT NULL, have INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '');
  CREATE INDEX project_parts_of ON project_parts (project_id);
  CREATE TABLE project_log (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, at TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL);
  CREATE INDEX project_log_of ON project_log (project_id, at);
  CREATE TABLE recordings (id TEXT PRIMARY KEY, title TEXT NOT NULL, event_id TEXT, note_id TEXT, started_at TEXT NOT NULL, ended_at TEXT, text TEXT NOT NULL, result TEXT NOT NULL DEFAULT '', state TEXT NOT NULL);
  CREATE TABLE phone_links (task_id TEXT PRIMARY KEY, remote_id TEXT NOT NULL, title TEXT NOT NULL, due TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE phones (id TEXT PRIMARY KEY, name TEXT NOT NULL, secret TEXT NOT NULL, created_at TEXT NOT NULL, last_at TEXT NOT NULL);
  `,
  // Assignments and exams of a course, and the files that belong to them
  `
  ALTER TABLE topics ADD COLUMN target REAL;
  CREATE TABLE course_work (id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, brief TEXT NOT NULL DEFAULT '', due_date TEXT, due_time TEXT, weight REAL, grade REAL, done_at TEXT, task_id TEXT, created_at TEXT NOT NULL, deleted_at TEXT);
  CREATE INDEX course_work_of ON course_work (topic_id);
  CREATE TABLE course_steps (work_id TEXT NOT NULL REFERENCES course_work(id) ON DELETE CASCADE, task_id TEXT NOT NULL, PRIMARY KEY (work_id, task_id));
  -- With a course its open work goes too, and comes back with it.
  CREATE TRIGGER topics_gone AFTER UPDATE OF deleted_at ON topics WHEN new.deleted_at IS NOT NULL AND old.deleted_at IS NULL BEGIN
    UPDATE tasks SET deleted_at = new.deleted_at WHERE deleted_at IS NULL AND completed_at IS NULL AND id IN (SELECT task_id FROM course_work WHERE topic_id = new.id UNION SELECT s.task_id FROM course_steps s JOIN course_work w ON w.id = s.work_id WHERE w.topic_id = new.id);
  END;
  CREATE TRIGGER topics_back AFTER UPDATE OF deleted_at ON topics WHEN new.deleted_at IS NULL AND old.deleted_at IS NOT NULL BEGIN
    UPDATE tasks SET deleted_at = NULL WHERE deleted_at = old.deleted_at AND id IN (SELECT task_id FROM course_work WHERE topic_id = new.id UNION SELECT s.task_id FROM course_steps s JOIN course_work w ON w.id = s.work_id WHERE w.topic_id = new.id);
  END;
  -- What is handed in needs no more steps. They open again together with it.
  CREATE TRIGGER work_done AFTER UPDATE OF completed_at ON tasks WHEN new.completed_at IS NOT NULL AND old.completed_at IS NULL BEGIN
    UPDATE tasks SET completed_at = new.completed_at WHERE completed_at IS NULL AND id IN (SELECT s.task_id FROM course_steps s JOIN course_work w ON w.id = s.work_id WHERE w.task_id = new.id);
  END;
  CREATE TRIGGER work_open AFTER UPDATE OF completed_at ON tasks WHEN new.completed_at IS NULL AND old.completed_at IS NOT NULL BEGIN
    UPDATE tasks SET completed_at = NULL WHERE completed_at = old.completed_at AND id IN (SELECT s.task_id FROM course_steps s JOIN course_work w ON w.id = s.work_id WHERE w.task_id = new.id);
  END;
  CREATE TRIGGER attachments_topic AFTER DELETE ON topics BEGIN DELETE FROM attachments WHERE kind = 'topic' AND ref = old.id; END;
  CREATE TRIGGER attachments_work AFTER DELETE ON course_work BEGIN DELETE FROM attachments WHERE kind = 'work' AND ref = old.id; END;
  `,
  // Which cloud AI wrote an answer. Empty when it was made on this computer.
  `ALTER TABLE assistant_messages ADD COLUMN cloud TEXT NOT NULL DEFAULT '';`,
  // Pages the user describes, their parts, and what is in them
  `
  CREATE TABLE spaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', opened_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT);
  CREATE TABLE space_parts (id TEXT PRIMARY KEY, space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, kind TEXT NOT NULL, name TEXT NOT NULL, setup TEXT NOT NULL DEFAULT '{}', position INTEGER NOT NULL, deleted_at TEXT);
  CREATE INDEX space_parts_of ON space_parts (space_id);
  CREATE TABLE space_items (id TEXT PRIMARY KEY, part_id TEXT NOT NULL REFERENCES space_parts(id) ON DELETE CASCADE, group_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', day TEXT, time TEXT, done_at TEXT, vals TEXT NOT NULL DEFAULT '{}', task_id TEXT, hid INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT);
  CREATE INDEX space_items_of ON space_items (part_id);
  CREATE TRIGGER space_items_ai AFTER INSERT ON space_items BEGIN
    INSERT INTO search_index(kind, ref, title, body) VALUES ('space', new.id, new.title, new.body);
    INSERT OR REPLACE INTO search_ref VALUES ('space', new.id, last_insert_rowid());
  END;
  CREATE TRIGGER space_items_au AFTER UPDATE OF title, body ON space_items BEGIN
    UPDATE search_index SET title = new.title, body = new.body WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'space' AND ref = new.id);
  END;
  CREATE TRIGGER space_items_ad AFTER DELETE ON space_items BEGIN
    DELETE FROM search_index WHERE rowid = (SELECT row FROM search_ref WHERE kind = 'space' AND ref = old.id);
    DELETE FROM search_ref WHERE kind = 'space' AND ref = old.id;
    DELETE FROM attachments WHERE kind = 'space' AND ref = old.id;
  END;
  `,
  // What comes back every week, such as classes and shifts: an event with a kind
  `ALTER TABLE events ADD COLUMN slot TEXT NOT NULL DEFAULT ''`,
]

export const SCHEMA_VERSION = MIGRATIONS.length

/** upTo is only for tests that upgrade older data. */
export function migrate(db: Db, upTo = SCHEMA_VERSION) {
  const current = db.pragma('user_version', { simple: true }) as number
  if (current > SCHEMA_VERSION) throw new Error('This data was saved by a newer version of Asistoo. Update the app to open it.')
  for (let v = current; v < upTo; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!)
      db.pragma(`user_version=${v + 1}`)
    })()
  }
}
