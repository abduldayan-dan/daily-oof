# Daily Oof: build brief v1

The D3 branding is already live in the product. This file is about features only.

## Before you start

- Read the existing codebase first. Don't break Google sign-in (Arbisoft Workspace only) or existing tasks.
- Build every new screen and component from the existing styles, tokens and components. Don't introduce new colours, fonts, radii or patterns. If something genuinely new is needed (for example tombstones or the Wrapped card), match the existing look and check with Dan.
- Build in the order below. Each step should be usable on its own before moving on.
- If something isn't covered here, ask Dan. Don't invent features.
- Keep everything free:
  - Supabase free tier.
  - Netlify free tier. A production deploy costs credits, so use deploy previews while iterating and ship to production in batches.
  - No paid services and no payment card anywhere.
- Every new table or column must be covered by Supabase row-level security, so users only ever see their own data.
- All user-facing copy goes in one file (for example `copy.ts`) so Dan can edit the voice without touching components.
- Copy is lowercase and witty, matching the voice already in the app ("name the dread", "add oof").

## What this version is

Daily Oof is Dan's personal weapon for holding everything he has open across clients and projects. This version adds:

- personality: rot, roasts and the graveyard
- one place per project to pick up where you left off
- faster capture
- a weekly sweep that keeps the list clean

## Out of scope for this version

Do not build any of these:

- Claude or any AI integration
- Google Calendar, meeting briefs, meeting mode, doodle canvas
- streaks, notifications, reminders, "fresh start" screens or any other return mechanics
- auto-deleting or auto-burying tasks
- auto-archiving done tasks
- sharing, teams, or other users' data

---

## 1. Foundations (data)

Add to tasks:

| field | purpose |
|---|---|
| `last_touched_at` | set on create, edit, reschedule, keep (in sweep), resurrect |
| `priority` | nullable boolean, set only by `!` in capture |
| `buried_at` | nullable; set means the task is in the graveyard |
| `handed_off_to` | nullable text (a person's name) |
| `handed_off_note` | nullable text |
| `handed_off_at` | nullable timestamp |
| `completed_at` | if it doesn't exist already |

Add to projects:

| field | purpose |
|---|---|
| `status_line` | one editable line, e.g. "waiting on client feedback for v2 flows" |
| `status_updated_at` | timestamp |

Add a `task_events` table:

- columns: `task_id`, `user_id`, `type`, `created_at`
- types: `created`, `completed`, `buried`, `resurrected`, `handed_off`, `kept`, `rescheduled`
- it feeds the kill count and Oof Wrapped

**Done when:** migrations run cleanly on the existing data, existing tasks get `last_touched_at` = their created date, and RLS policies cover everything new.

## 2. Capture

- Press `N` from anywhere in the app to focus the add-task bar. `Esc` leaves it.
- Natural language parsing as you type, shown as small tags before saving:
  - `#acme` sets the project (create it if it doesn't exist, after a confirm tag)
  - dates such as `today`, `tomorrow`, `fri`, `next week`, `dec 20`
  - `!` sets priority. There is no priority picker anywhere else.
- The parsed words are removed from the task title.
- Paste a list (several lines, bullets or numbers) into the bar and it offers to split it into separate tasks, with a preview. `#project` on the first line applies to all of them.
- New tasks default to the project you're currently viewing.

**Done when:** "send flows to sara fri #acme !" saves as "send flows to sara", due Friday, project acme, priority on. Pasting 5 bullet lines creates 5 tasks after one confirm.

## 3. Rot meter and roasts

Rot is days since `last_touched_at`, counted in the user's timezone. A task with a future due date doesn't rot until that date passes. Done and buried tasks don't rot.

| stage | days | row treatment |
|---|---|---|
| fresh | 0 to 2 | normal |
| stale | 3 to 6 | small age label ("4d"), slightly faded |
| rotting | 7 to 13 | age label, more faded, roast shown on hover or focus |
| dying | 14+ | strongest treatment, roast always visible, eligible for the weekly sweep |

- Thresholds live in one config so Dan can tune them.
- The visual treatment must stay readable: WCAG AA contrast (4.5:1) even at the most faded stage.
- The first time a task reaches "stale", show a one-line explainer of the rot meter, once only.

Roasts:
- a bank of lines per stage in the copy file
- picked at random, with `{days}` and `{title}` placeholders
- they roast the task or the user, never other people

Starter lines (Dan will edit):

- stale: "{days} days. it's getting comfortable."
- stale: "this one's starting to smell."
- rotting: "{days} days. it has a name now."
- rotting: "this task has seen things."
- dying: "{days} days. it's writing its will."
- dying: "at this point it's a lifestyle."

**Done when:** a task untouched for 8 days shows "8d", the rotting treatment and a roast. Editing it resets it to fresh.

## 4. The graveyard

- **Delete becomes bury.** Deleting a task sets `buried_at`, removes it from lists and shows a short toast with undo. There is no "are you sure" dialog.
- **Graveyard view** in the sidebar shows buried tasks as tombstones: title, project, how long it lived, and an epitaph.
  - Example epitaph: "here lies '{title}'. died after {days} days of neglect. it believed in you."
- Actions on each tombstone:
  - **resurrect:** back to the list as fresh, logs `resurrected`
  - **hand off:** asks for a name (required) and a note (optional). The task leaves your active list and is recorded as "handed to {name}" in the project's record.
- Permanent deletion is only possible from the graveyard, with one specific confirm ("delete '{title}' forever"). This is the only confirm dialog in the app.
- Tombstones should look good in a screenshot. This is the feature people will share.

**Done when:** you can bury, undo, resurrect and hand off a task, and nothing is lost without the explicit "forever" step.

## 5. Weekly sweep

- A sidebar item shows a count of tasks in the "dying" stage ("7 need a verdict"). There are no notifications. Dan opens it when he wants.
- The sweep shows one card at a time: title, project, age, roast.
- Three actions, with keyboard shortcuts:
  - **keep:** resets rot, logs `kept`
  - **reschedule:** pick a date, which resets rot
  - **bury:** to the graveyard
- The end screen shows what happened ("kept 3, buried 4").
- Empty state: "nothing to judge. suspicious."

**Done when:** a sweep of 10 cards takes under 2 minutes with the keyboard alone.

## 6. Where Was I? (project cockpit)

Projects lead the sidebar. Each project page shows, top to bottom:

1. **Status line.** Editable inline, with "updated {n} days ago".
2. **Open.** Open tasks grouped by rot stage (dying first), with priority marked.
3. **Handed off.** Tasks handed to others, with name, note and date.
4. **Done.** The full record, newest first, grouped by week. It is never auto-archived or hidden, and it's searchable.

Also fix from the earlier review: any stat labelled "this month" that really counts the last 30 days must say "last 30 days".

**Done when:** opening a project you haven't touched in a month tells you in one screen what's open, what's stuck, who has what, and what's already been done.

## 7. Fun

- **Kill animation and sound** when a task is completed:
  - small, quick, satisfying
  - a mute toggle
  - respects `prefers-reduced-motion`
- **Kill count:** "killed this week: {n}" in the sidebar or the done view.
- **Oof Wrapped:** a monthly recap available from the 1st of each month, from `task_events`:
  - tasks killed, buried, resurrected
  - the longest-rotting task
  - the most-dodged project
  - the longest "handed off" wait
  - It's designed as a full-screen card for screenshots.
  - There's a toggle to hide project and task names before sharing, because they may be client names. Hidden is the default.

**Done when:** Wrapped for a month with data renders as one screenshot-ready card, with names hidden by default.

---

## Final checklist

- [ ] RLS covers every new table and column
- [ ] Contrast passes AA in light and dark at every rot stage
- [ ] Keyboard works for capture, sweep and graveyard actions
- [ ] All copy lives in one file
- [ ] Done tasks are never deleted or hidden automatically
- [ ] Nothing is permanently deleted without the "forever" confirm
- [ ] No paid service, API key or card added
- [ ] Existing tasks and sign-in still work
