# AGENTS.md

## Project
- Name: Striklyn
- Purpose: SaaS accountability and habit check-in Telegram bot that prompts group members daily to check off goals, tracks streaks, and summarizes weekly consistency.
- Users and chats: PRIVATE / GROUP / ADMIN
- atm project_id: 5
- GitHub repo: https://github.com/codedby7/striklyn.git (branch `main`, already has `LICENSE`)

## Stack
- TypeScript, Bun (packages, scripts, tests)
- grammY (bot), Hono (HTTP routes)
- Cloudflare Workers (runtime), D1 (database), webhook updates only

## Start of every session
1. Read this file, then call `project_status` for this project.
2. Read only the documents needed for the current stage (table below).
3. Call `task_list` for open work, then state the stage and task you are working on.

| Stage | Read | Write |
|---|---|---|
| 1-2 Research, requirements | research notes | `docs/PRD.md` |
| 3-5 Planning, design | `PRD.md` | `ARCHITECTURE.md`, `BOT_UX.md`, `TEST_PLAN.md`, atm tasks |
| 6-8 Setup, build, test | `ARCHITECTURE.md`, `BOT_UX.md`, `TEST_PLAN.md` | code, tests, task status, `RELEASE_RUNBOOK.md` |
| 9-10, 13 Review, security, fixes | `ARCHITECTURE.md`, `REVIEW_CHECKLIST.md` | findings, fix tasks, fixes |
| 11-12, 14-16 Testing, release | `TEST_PLAN.md`, `RELEASE_RUNBOOK.md` | results, runbook updates |

All documents live in `docs/`. Save plans and designs there, not in a second location.

## Tasks (atm plugin)
Tasks live in atm only. Do not create `TASKS.md` or other task lists.

- New project: `project_create` once, then record its ID above.
- Planning: `task_add_batch` with `depends_on`. Put acceptance criteria in each description.
- Pick work: `task_next`, then `task_get`, then `task_start`. One task in progress per agent.
- Finish: `task_complete` with the verification result (command run and outcome).
- Blocked or failed: `task_fail` with the reason.
- Review findings that need work: `task_add`, with the severity in the title.
- Retrying: check `task_events` first so you do not repeat a failed approach.

## Finishing a task (commit and push)
Do these in order for each atm task:

1. Run tests and type check. If they fail, do not commit.
2. Stage only this task's files by name. Never `git add -A` or `git add .`.
3. Check the staged diff and run Gitleaks on it. Stop if it finds a secret.
4. Commit: `type(scope): summary [atm <task_id>]`.
5. Push `main`. This push needs no extra approval.
6. Call `task_complete` with the test result, and commit hash.

Never force-push or rewrite pushed history without approval.
If the push fails, leave the task in progress and report the error.

## Work loop
In a build session, after `task_complete`, call `task_next` and start the next task
without waiting to be asked.

Stop and report when any of these is true:
- `task_next` returns null (say whether tasks are still blocked or failed)
- the next task needs approval (see "Ask first") or a decision from the owner
- a task failed, or tests still fail after two fix attempts
- the current milestone is finished, or 5 tasks are done this session
- the next task is review, security or release work (needs its own session)

## Commands
- Install: `bun install`
- Run locally: `bunx wrangler dev` (needs Node installed; do not add `--bun`)
- Test: `bun test`
- Type check: `bunx tsc --noEmit`
- Binding types: `bunx wrangler types` (after any binding change)
- Local migrations: `bunx wrangler d1 migrations apply striklyn-db --local`
- Deploy dry run: `bunx wrangler deploy --dry-run`

## Platform rules
- The code runs on Workers, not Bun. Do not use `Bun.*` or `bun:*` in `src/`.
- Create the bot per request or from the Workers `env`. No state in memory between requests.
- D1 allows 100 bound parameters per query. Chunk `IN (...)` lists and bulk inserts.
- D1 queries per invocation are capped by plan. Check this for loops and fan-out.
- Change the schema only through a new file in `migrations/`.
- Telegram updates can arrive more than once. Make handlers safe to repeat.
- `bun test` does not run the Workers runtime. Verify D1 and webhook behavior with `wrangler dev`.

## Ask first
Get explicit approval before you:
- change the database schema or delete data
- run `project_delete` or `task_delete`
- add a dependency, skill or external service
- change anything in production (deploy, remote migration, webhook, secrets)
- change requirements or architecture that were already approved

## Always
- Keep tokens and secrets out of code, logs, commits and chat.
- Validate the webhook secret.
- Check authorization in every command and button callback.
- Bind SQL values as parameters. Never build SQL from user input.
- Check current Cloudflare and Telegram docs before relying on a limit or API.
- Add or update tests with each behavior change.

## Never
- Invent requirements. Write `TBD` and ask.
- Remove or weaken a test to make it pass.
- Say something works without having run it.

## Done means
- Acceptance criteria in the task description are met.
- Tests and type check pass, with the output shown.
- Affected documents are updated.

## End of every session
- Every task you started is completed, failed, or noted in its description as unfinished (`task_update`).
- Record design decisions in `docs/ARCHITECTURE.md` or `docs/BOT_UX.md`.
- Report what is done, open and blocked.
```[cite: 1]

Once you run `project_create` in atm and confirm your D1 binding name (if different from `striklyn-db`) plus your SaaS billing/tier rules, replace `TBD` in `atm project_id` and update `docs/PRD.md`.