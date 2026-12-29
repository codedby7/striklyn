# Architecture: Striklyn

Status: Draft (based on PRD draft of 2026-12-29)

## 1. Overview
    Telegram -> Hono POST /webhook -> grammY -> D1
    Cron (every 5 min, UTC) -> due jobs -> D1 -> Telegram
TypeScript, one Cloudflare Worker, one D1 database, Free plan. Bun for tooling.

## 2. Code layout
| Path | Responsibility |
|---|---|
| `src/index.ts` | Hono routes, `fetch` and `scheduled` handlers |
| `src/bot/` | Commands, callbacks, message text |
| `src/db/` | All SQL |
| `src/services/` | Day opening, settlement, streaks, summary (pure logic where possible) |
| `migrations/` | Schema changes |

## 3. Routes, updates and jobs
| Entry | Purpose | Auth |
|---|---|---|
| `POST /webhook` | Messages, `callback_query`, `my_chat_member`, `chat_member` | Secret token |
| `GET /health` | Liveness | None, returns no data |
| Cron `*/5 * * * *` | Run due jobs | Cloudflare only |

`chat_member` must be listed in `allowed_updates`, and the bot must be a group admin.

**Private views.** Tapping My goals sends an ephemeral reply to that callback;
later taps edit it. Goals are added with ephemeral commands, so names stay private.
Verified in a grammY 1.48.1 (`grammy/web`) spike (`src/bot/ephemeral.ts`,
`tests/ephemeral.test.ts`):
- `sendMessageEphemeralForCallback` (raw `sendMessage` with
  `ephemeral_message_parameters.callback_query_id`, no `chat_id`) plus
  `answerCallbackQuery` sends a view only the pressing user sees.
- Edits from that view carry `ephemeral_message_id` and use
  `editEphemeralMessageText(chat_id, receiver_user_id, ephemeral_message_id, ...)`.
- Commands registered with `setMyCommands(..., { scope: { type: "all_group_chats" } })`
  and `is_ephemeral: true` keep command replies private; private commands still
  reply in the private chat. Names and titles are HTML-escaped.

**Jobs**, per group in its local time:
| Kind | When | Work |
|---|---|---|
| settle | After midnight, before open | Close the previous day, update streaks |
| open | Start of the day | Snapshot goals and counted members |
| prompt | Prompt time | Post the group card |
| reminder | Reminder time, if on | Post the unfinished count |
| summary | Monday at summary time | Post last week's results |

## 4. Data model
Instants are epoch ms (INTEGER). Local calendar dates are TEXT `YYYY-MM-DD`.

```sql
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
```

| Query | Index used |
|---|---|
| Due jobs | `idx_jobs_due` |
| A member's goals | `idx_goals_owner` |
| Today's view and check-off | `day_goals` primary key |
| Day lookup, weekly summary | `days` unique key, `member_days` primary key |

- Limits of 3 shared and 5 personal goals: one guarded `INSERT ... SELECT`.
- Required goals: `(2 * total + 2) / 3` in integer math (2/3 rounded up).
  The same formula gives the members needed for a group day.
- Retention: prune `days` older than 35 days (totals live in `members`).
  Delete left members and removed groups after 90 days.

## 5. Reliability
- **Duplicate updates:** buttons set an explicit value (done or not done), never toggle.
  Inserts use unique keys.
- **Old buttons:** `callback_data` carries the day ID; a non-open day is refused.
- **Overlapping cron:** claim with `UPDATE ... SET status='running' ... RETURNING`.
  An expired lease can be reclaimed.
- **Settlement:** one `db.batch()` transaction; every statement requires `status='open'`,
  and the last sets `settled`. Re-running changes nothing.
- **Missed runs:** jobs are processed oldest date first, so no day is skipped.
- **Sending:** a definite Telegram error is retried (429 after `retry_after`, 3 attempts).
  A timeout is ambiguous: prompts are retried (a duplicate card is harmless),
  summaries and reminders are not (they could post twice).
- **Prompt never posted:** mark the day `void`; streaks and totals stay unchanged.
- **Group upgraded to supergroup:** move rows to the new `chat_id`.
- **Bot removed:** set `removed_at`, stop jobs.

## 6. Limits budget
| Limit (Free) | Value | Plan |
|---|---|---|
| [CPU time](https://developers.cloudflare.com/workers/platform/limits) | 10 ms | Set-based SQL; measure settlement and summary |
| Subrequests (same page) | 50 | At most 5 jobs per run |
| Cron triggers (same page) | 5 per account | 1 each for staging and production |
| [D1 queries](https://developers.cloudflare.com/d1/platform/limits/) | 1,000 per invocation | No query per member in loops |
| D1 parameters (same page) | 100 per query | `INSERT ... SELECT`, no long `IN` lists |
| [Telegram group messages](https://core.telegram.org/bots/faq) | 20 per minute | A few per day; edit instead of resend |

Pilot load (75 members, 1,500 events a day) is small. CPU time is the main unknown.

## 7. Security
| Threat | Protection | Test |
|---|---|---|
| Forged webhook | Check secret token | Wrong token is rejected |
| Acting on another member's goals | Filter by `from.id` and `chat.id`; never trust `callback_data` | Altered IDs are refused |
| Non-admin changes settings | `getChatMember` on every admin action | Member is refused |
| Private goal names leak | Ephemeral only; never logged | Inspect group messages and logs |
| Markup injection | Escape names and titles | Names with markup |
| Flooding | 30 actions per user per minute (Workers rate limiting binding) | Burst test |
| Leaked token | Wrangler secrets; never logged | Secret scan |

## 8. Environments and secrets
Separate staging and production bots, Workers and D1 databases.
Secrets: `BOT_TOKEN`, `WEBHOOK_SECRET`.

## 9. Decisions
| Decision | Why | Rejected |
|---|---|---|
| Snapshot goals daily | Changes apply next day | Reading live goals |
| Versioned settings | Same rule for settings | Updating in place |
| Cron plus `jobs` table | Free, retryable | Queues, Durable Objects |
| Store running totals | Allows pruning history | Keeping every day |
| Bun-only tooling and verification | Bun for packages, scripts, tests and integration harness; `bunx wrangler d1 migrations apply striklyn-db --local` / `d1 execute --local` for real local D1; fake D1 over `bun:sqlite` (migrations applied) in tests; `wrangler types --include-runtime=false` with `@cloudflare/workers-types` | `wrangler dev` and full runtime type generation (require Node's undici dispatcher; return 503 under Bun per `oven-sh/bun#39247`; same finding in `firstbid` docs) |

## Open before building
- [x] Ephemeral replies, edits and commands work with the chosen grammY version (1.48.1, `grammy/web`; 7 tests pass)
- [ ] CPU time measured with 30 members in one group
- [ ] Owner accepts that a summary may be skipped rather than risk posting twice
- [ ] Owner approves the PRD and this file