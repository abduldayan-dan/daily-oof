# Daily Oof: build brief v2, shared lists

Everything in brief v1 is built and live. This brief adds one feature: shared lists. Build it on top of what exists, using the existing styles and components.

## Before you start

- Read the current codebase and schema first. Don't break sign-in, existing tasks, the graveyard, the sweep or Wrapped.
- Keep everything free:
  - Supabase free tier.
  - Netlify free tier, using deploy previews while iterating.
  - No paid services and no email sending service.
- If something isn't covered here, ask Dan. Don't invent features.
- New copy goes in the existing copy file, in the same lowercase voice.

## What this feature is

Dan can create a list and invite one or more teammates to it. For example:

- "IS · areej": Dan and Areej
- "IS · sarmad": Dan and Sarmad

Both lists sit under an "Interiors Source" group in Dan's sidebar.

Teammates are normal Daily Oof users with their own private projects. A shared list simply shows up in their sidebar too.

The key idea: **everything stays in one place.** A task in a shared list that's assigned to you also shows up in your own views (all, today). It's the same task, not a copy, so checking it anywhere checks it everywhere.

## Out of scope

Do not build any of these:

- sign-in for non-Arbisoft accounts (the Workspace restriction stays for now)
- email or push notifications, invite emails
- co-owners, custom roles or a permissions settings screen
- group tags like @team (individuals only)
- real-time sync (refresh on page load and when the window regains focus is enough)

---

## 1. Data

**Groups** (`project_groups`)
- A personal sidebar folder, e.g. "Interiors Source".
- Each user organises their own sidebar, so Dan's grouping doesn't affect Areej's.
- Add `group_id` (nullable) per user per project, via the membership table below.

**Memberships** (`project_members`)
- columns: `project_id`, `user_id` (nullable until accepted), `invited_email`, `role` (`owner` or `member`), `status` (`pending` or `active`), `group_id` (nullable, the member's own sidebar folder), `last_seen_at`, `welcomed_at` (nullable)
- The project's creator is its `owner`. Existing projects get an owner row for their current user.

**Tasks** (add)
- `created_by`
- `assignee_id` (nullable)

**Notes** (`task_notes`)
- columns: `task_id`, `author_id`, `body`, `created_at`

**Events**
- `task_events` gets an `actor_id`, so Wrapped and history know who did what.

**Done when:**
- Migrations run on the live data without changing what Dan currently sees.
- Every new table has row-level security.

## 2. Permissions

| action | owner (Dan) | member (Areej) |
|---|---|---|
| see all tasks in the list | yes | yes |
| add tasks | yes | yes |
| edit, reschedule, bury a task | any task | only tasks they created |
| mark done / reopen | any task | any task |
| add notes | yes | yes |
| assign a task (`@name`) | to any list member | to any list member |
| delete forever (from graveyard) | any task in the list | only tasks they created |
| invite or remove people, rename or delete the list | yes | no |

Enforce all of this in Supabase RLS, not just in the UI.

## 3. Inviting

- On a list he owns, Dan opens "share" and enters an email address. This creates a `pending` membership.
- No email is sent. Dan tells the person himself.
- When that person signs in with that Google account, the pending invite becomes `active` and the list appears in their sidebar.
- Dan can remove a member. Their access ends immediately:
  - tasks they created stay in the list
  - tasks assigned to them become unassigned
- The list shows member avatars or initials in its header.

**Done when:** Dan invites a second test account, which signs in and sees the list. After removal, it no longer can, even through direct API calls.

### The invitation (welcome modal)

The first time a member opens Oof after being added to a shared list, they see a formal invitation. The design is the "Welcome 2 · formal invitation" artboard on the Daily Oof design canvas (dark and light): https://claude.ai/artifact/HzUDNQE6e4WCuT5mnSnzGe#artboard-Welcome-invite

**Layout**
- A centred modal card over the dimmed, lightly blurred app.
- The card has a thin inner border, like a printed invitation.

**Copy** (in the copy file; `{owner}` and `{list}` are filled in):
- small line: "you are cordially invited to"
- title (serif): `{list}`
- the logo mark under the title
- body: "{owner} made a list especially for you."
- muted line: "misery loves company. dress code: dread."
- primary button: "accept the dread"
- text button: "pretend i didn't see this"

**Behaviour**
- It shows once per list, per member. Store a `welcomed_at` timestamp on the membership.
- "accept the dread" opens that list and sets `welcomed_at`.
- "pretend i didn't see this", Esc, or clicking outside closes it and sets `welcomed_at`. The member is still on the list; the list stays in their sidebar with the new-activity dot.
- The invitation doesn't control access. The membership is already active on sign-in.
- If several lists were shared since their last visit, show one invitation at a time, oldest first.
- The list's owner never sees it.
- Accessibility:
  - It's a real modal: focus moves to "accept the dread" and stays trapped in the card.
  - Focus returns to the page on close.
  - Respects `prefers-reduced-motion` for any entrance animation.

**Done when:** a member signs in, sees the invitation once for each new list, and never sees it again for that list after either button.

## 4. Assigning, and "everything in one place"

- In a shared list, typing `@areej` in capture assigns the task.
  - Names autocomplete from that list's members only.
  - `@me` assigns to yourself.
- An assigned task shows in two places:
  - in the shared list
  - in the assignee's own all and today views, with a small label showing which list it's from ("IS · areej")
- It's one row in the database. Completing, editing or noting it from either place updates both, because they're the same task.
- Unassigned tasks only show in the shared list.

**Done when:**
- A task assigned to Dan in "IS · areej" appears in Dan's today view.
- Ticking it there shows it as done in the shared list for Areej.
- There are no duplicate rows.

## 5. Notes

- Each task gets a small notes thread, opened from the row.
- A note count shows on the row.
- Notes are visible to everyone on the list. Authors can delete their own notes.
- Adding a note counts as touching the task, so it resets rot.

**Done when:** Areej adds a note, and Dan sees it and the count after a refresh.

## 6. Something new since you last looked

- A shared list shows a small dot in the sidebar when someone else has added a task, a note or a completion since you last opened that list.
- Use `last_seen_at` on the membership.
- This replaces notifications. Keep it subtle.

## 7. How existing features behave in shared lists

- **Rot:** any member's action (edit, done, note, reschedule) touches the task and resets rot for everyone. Age labels and roasts show to everyone. Roasts are about the task, never about a person.
- **Weekly sweep:** shows dying tasks assigned to you, plus unassigned dying tasks in lists you own.
- **Graveyard:** buried shared tasks appear in the list owner's graveyard. A member who buried a task they created can also see and resurrect it.
- **Where Was I?:** the shared list works like any project page, with status line, open, handed off and done. Only the owner edits the status line. Done entries show who completed each one.
- **Wrapped:** counts only your own actions. Names stay hidden by default when sharing.
- **Capture:** `#list` and `@person` combine, e.g. "send moodboard fri #is-areej @areej".

---

## Security tests (required before shipping)

Use three test accounts (A owns a list, B is a member, C is unrelated). Check each through the UI and through direct Supabase API calls:

- [ ] C cannot see A's shared list, its tasks or its notes
- [ ] B cannot see any of A's private projects
- [ ] A cannot see any of B's private projects
- [ ] B cannot edit, bury or delete-forever tasks A created
- [ ] B cannot invite, remove people or rename the list
- [ ] After A removes B, B loses all access immediately

## Final checklist

- [ ] Assigned tasks appear in the assignee's views and stay in sync with no duplicates
- [ ] The Interiors Source grouping is per user
- [ ] Existing personal projects and features behave exactly as before
- [ ] No email service, paid service or card added
- [ ] All new copy lives in the copy file
