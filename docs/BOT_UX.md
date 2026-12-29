# Bot UX: Striklyn

Status: Draft (based on draft PRD and ARCHITECTURE)

## 1. Voice and format
Short, friendly, no blame. English. HTML parse mode; escape names and goal titles.
"Private" means an ephemeral message only that user sees.
`{...}` is filled in by the bot.

## 2. Bot profile
| Field | Text |
|---|---|
| Name | Striklyn |
| Short description | Daily goal check-ins, streaks and weekly summaries for study groups. |
| Description | Striklyn helps study groups stay on track. Set shared and personal goals, check them off each day, and build streaks together. Add me to a group and send /setup. |

## 3. Sample chats
**Daily card (group)**

    📚 Tuesday, 5 Jan
    Today's shared goals:
    1. Study 1 hour
    2. Review notes
    👥 Group streak: 4 days
    [ My goals ] [ Join ]

**My goals (private)**

    Your goals today: 1/3. You need 2.
    🔥 Streak: 4 days (best 9) · Freeze: available
    [ ✅ Study 1 hour ]
    [ ⬜ Review notes ]
    [ ⬜ Read 20 pages ]

Tapping a goal marks or unmarks it and updates this message.
At 2/3 the first line becomes: "Done for today ✅ 2/3".

**Reminder (group)**

    ⏰ {n} members haven't finished today's goals yet.
    [ My goals ]

**Weekly summary (group)**

    📊 Week of 4-10 Jan
    Asha: 6/6 days · streak 12
    Ravi: 4/6 days · streak 2
    Group: 5/6 days · streak 4

## 4. Commands (all private)
| Command | Feature | Who | Success reply |
|---|---|---|---|
| `/setup` | F1 | Admin | "Setup saved. First goals start tomorrow. Set your /timezone and add shared goals with /addshared." and posts the Join message |
| `/settings` | F1 | Admin | Current values and the commands that change them |
| `/timezone Asia/Kolkata` | F1 | Admin | "Timezone: {tz}. Applies from tomorrow." |
| `/prompttime 08:00` | F1 | Admin | "Daily card at {time}, from tomorrow." |
| `/summarytime 09:00` | F1 | Admin | "Weekly summary Mondays at {time}." |
| `/restdays sat sun` or `none` | F1 | Admin | "Rest days: {days}. Applies from tomorrow." |
| `/reminder on` or `off` | F9 | Admin | "Reminder {on/off}, from tomorrow." |
| `/addshared {goal}` | F1 | Admin | "Added. Starts tomorrow." |
| `/editshared {number} {goal}` | F1 | Admin | "Updated from tomorrow." |
| `/removeshared {number}` | F1 | Admin | "Removed from tomorrow." |
| `/mygoals` | F3, F4 | Member | Today's view, then numbered shared and personal goals |
| `/addgoal {goal}` | F3 | Member | "Added. Starts tomorrow." |
| `/editgoal {number} {goal}` | F3 | Member | "Updated from tomorrow." |
| `/removegoal {number}` | F3 | Member | "Removed from tomorrow." |
| `/deleteme` | F8 | Member | Confirmation (below) |
| `/help` | all | Anyone | Member commands; admins also see admin commands |

## 5. Buttons
| Label | Shown on | `callback_data` | Result | Who |
|---|---|---|---|---|
| Join | Join message, daily card | `join` | Alert: "You're in. Your first day is tomorrow." | Anyone in group |
| My goals | Daily card, reminder | `my:{day}` | New private view | Members |
| ✅ / ⬜ {goal} | Private view | `c:{day}:{goal}:{0 or 1}` | Edits the view | Owner |
| Yes, delete | Delete confirmation | `del:y` | "Your data is deleted." | Owner |
| Cancel | Delete confirmation | `del:n` | "Nothing was deleted." | Owner |

All values are under 64 bytes. Permission is checked on every tap.

## 6. Flows
No multi-step forms and no stored chat state.

**Delete:** `/deleteme` shows "Delete your goals, check-offs and streaks in this
group? This cannot be undone." with [ Yes, delete ] [ Cancel ].
Ignoring it changes nothing.

## 7. Automatic messages
| Message | When | How to stop |
|---|---|---|
| Daily card | Prompt time, not on rest days | Admin sets rest days or removes the bot |
| Reminder | 20:00 if on and someone is unfinished | `/reminder off` |
| Weekly summary | Monday at summary time | Admin removes the bot |

## 8. Errors and empty states
| Situation | Reply (private or button alert) |
|---|---|
| Not set up | "An admin needs to send /setup first." |
| Not joined | "Tap Join first." |
| Not an admin | "Only group admins can do that." |
| Bot is not admin | "Make me a group admin, then send /setup again." |
| Used in a private chat | "Add me to a group and send /setup there." |
| Unknown command to the bot | "I don't know that one. Try /help." |
| Missing or bad value | "Try it like this: {example}" |
| Goal over 80 characters | "Keep goals to 80 characters or fewer." |
| Goal limit reached | "Limit reached ({3 shared / 5 personal}). Remove one first." |
| No goals | "No goals yet. Add one with /addgoal." |
| Joined today | "Your first day is tomorrow." |
| Old button | "That day is closed. Open today's card." |
| Not saved | "Not saved, try again." |
| Too many taps | "Slow down a little and try again in a minute." |
| Summary with no counted days | "No check-in days last week." |

## Open before approval
- [x] Private commands and views work in a grammY test (1.48.1 ephemeral callback replies/edits + ephemeral commands; `tests/ephemeral.test.ts`)
- [ ] Owner approves the wording