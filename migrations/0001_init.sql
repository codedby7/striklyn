CREATE TABLE chat_groups (
  chat_id INTEGER PRIMARY KEY,
  streak INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE group_settings (
  chat_id INTEGER NOT NULL REFERENCES chat_groups ON DELETE CASCADE,
  effective_date TEXT NOT NULL,
  timezone TEXT NOT NULL,
  prompt_minute INTEGER NOT NULL DEFAULT 480,
  reminder_minute INTEGER NOT NULL DEFAULT 1200,
  reminder_on INTEGER NOT NULL DEFAULT 0 CHECK (reminder_on IN (0,1)),
  summary_minute INTEGER NOT NULL DEFAULT 540,
  rest_days INTEGER NOT NULL DEFAULT 0,  -- bit per weekday
  PRIMARY KEY (chat_id, effective_date)
);

CREATE TABLE members (
  chat_id INTEGER NOT NULL REFERENCES chat_groups ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  counted_from TEXT NOT NULL,
  streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  met_days INTEGER NOT NULL DEFAULT 0,
  counted_days INTEGER NOT NULL DEFAULT 0,
  freeze_week TEXT,  -- Monday of the week the freeze was used
  left_at INTEGER,
  PRIMARY KEY (chat_id, user_id)
);

CREATE TABLE goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES chat_groups ON DELETE CASCADE,
  user_id INTEGER,  -- NULL means shared
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  removed_at INTEGER,
  FOREIGN KEY (chat_id, user_id) REFERENCES members ON DELETE CASCADE
);

CREATE TABLE days (
  id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES chat_groups ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','settled','void')),
  prompt_message_id INTEGER,
  met_count INTEGER,
  member_count INTEGER,
  UNIQUE (chat_id, local_date)
);

CREATE TABLE day_goals (
  day_id INTEGER NOT NULL REFERENCES days ON DELETE CASCADE,
  chat_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  goal_id INTEGER NOT NULL REFERENCES goals ON DELETE CASCADE,
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
  PRIMARY KEY (day_id, user_id, goal_id),
  FOREIGN KEY (chat_id, user_id) REFERENCES members ON DELETE CASCADE
);

CREATE TABLE member_days (
  day_id INTEGER NOT NULL REFERENCES days ON DELETE CASCADE,
  chat_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('met','frozen','missed')),
  PRIMARY KEY (day_id, user_id),
  FOREIGN KEY (chat_id, user_id) REFERENCES members ON DELETE CASCADE
);

CREATE TABLE jobs (
  chat_id INTEGER NOT NULL REFERENCES chat_groups ON DELETE CASCADE,
  kind TEXT NOT NULL,
  local_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','running','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  run_after INTEGER NOT NULL,
  lease_until INTEGER,
  PRIMARY KEY (chat_id, kind, local_date)
);

CREATE INDEX idx_jobs_due ON jobs(status, run_after);
CREATE INDEX idx_goals_owner ON goals(chat_id, user_id);
CREATE INDEX idx_day_goals_member ON day_goals(chat_id, user_id);
CREATE INDEX idx_day_goals_goal ON day_goals(goal_id);
CREATE INDEX idx_member_days_member ON member_days(chat_id, user_id);
