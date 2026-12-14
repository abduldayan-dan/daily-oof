# Daily Oof: brand and UI spec

Version 1, December 2026. Source of truth: the "D3" artboards on the Daily Oof redesign canvas (dark and light).

## How to use this file

You are restyling the existing Daily Oof app (Next.js, Supabase, deployed on Netlify) to this spec.

- Change the look only. Do not change data, auth, routes or behaviour.
- Apply everything below to the screens that exist today. Where this file says a screen or state is **not designed yet**, keep its current structure, apply the tokens, and list it in your summary instead of inventing a new design.
- Ignore any earlier styling (the old Nurture look: navy, orange-red, cream, DM Serif Display, Roboto Mono, 2px navy borders, offset shadows). Replace it fully.
- Support both dark and light themes. Default to the system setting (`prefers-color-scheme`), with a manual toggle if one is easy to add.
- Never use pill shapes (fully rounded ends) or circular buttons. Corners are rounded, not round.

## 1. Logo

The logo is two linked rings (the two o's of "oof") next to the word "daily oof" set in Jost. The second ring is green: one thing done, one still waiting.

Files are in `daily-oof-logos/`. All SVGs have transparent backgrounds and outlined text, so they need no font.

| Use | File |
|---|---|
| Sidebar, header, login screen (dark theme) | `svg/lockup-on-dark.svg` |
| Same, light theme | `svg/lockup-on-light.svg` |
| Mark alone (dark / light theme) | `svg/mark-on-dark.svg`, `svg/mark-on-light.svg` |
| One-colour versions | `svg/*-white.svg`, `svg/*-black.svg` |
| Browser tab | `favicon.ico` (16 and 32), `svg/favicon.svg` |
| Apple touch icon | `png/app-icon-black-rounded-180.png` |
| Web manifest icons | `png/app-icon-black-rounded-192.png`, `png/app-icon-black-rounded-512.png` |
| iOS or Android store icon (the OS applies its own mask) | `png/app-icon-black-square-1024.png` |
| Alternative icon colour | `*green*` files |

Rules:
- Don't recolour the rings except to the one-colour versions.
- Don't rebuild the mark from fonts or CSS circles. Use the SVGs: the over-under crossing is a masked gap, not a background-coloured stroke.
- Minimum size: lockup 120px wide; mark 24px wide. Below 24px use the favicon files, which drop the over-under detail on purpose.
- Clear space around the lockup: at least the height of one ring on every side.
- In the sidebar the lockup is about 140px wide (mark 29 × 24px, text 20px).

## 2. Colour

Green is the accent, never a background fill for large areas. Backgrounds stay neutral.

### Dark theme

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0A0B0B` | Page background |
| `--text` | `#E8E8EA` | Primary text |
| `--muted` | `#A1A1A6` | Secondary text, inactive nav, counts |
| `--placeholder` | `#76767B` | Input placeholder only |
| `--green` | `#1F6B47` | Filled buttons (with `--on-green` text) |
| `--green-text` | `#3FA36F` | Green text, checkbox borders, project dots, active counts |
| `--on-green` | `#F2F5F3` | Text and icons on `--green` |
| `--line` | `rgba(232,232,234,0.07)` | Row dividers |
| `--line-strong` | `rgba(232,232,234,0.14)` | Field and tag borders |
| `--rule` | `rgba(63,163,111,0.5)` | Line under each project section heading |
| `--selected-bg` | `rgba(31,107,71,0.28)` | Selected nav item |
| `--selected-border` | `rgba(63,163,111,0.55)` | Selected nav item border |
| `--field` | `rgba(232,232,234,0.03)` | Add-task field background |
| `--glass-bg` | `rgba(24,26,25,0.55)` | Sidebar panel |
| `--glass-border` | `rgba(232,232,234,0.12)` | Sidebar panel border |
| `--glass-shadow` | `inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 24px rgba(0,0,0,0.35)` | Sidebar panel |

### Light theme

| Token | Value |
|---|---|
| `--bg` | `#F7F7F5` |
| `--text` | `#0F1411` |
| `--muted` | `#5E5E63` |
| `--placeholder` | `#8A8A8F` |
| `--green` | `#1F6B47` |
| `--green-text` | `#1F6B47` |
| `--on-green` | `#F2F5F3` |
| `--line` | `rgba(15,20,17,0.07)` |
| `--line-strong` | `rgba(15,20,17,0.14)` |
| `--rule` | `rgba(31,107,71,0.45)` |
| `--selected-bg` | `rgba(31,107,71,0.08)` |
| `--selected-border` | `rgba(31,107,71,0.35)` |
| `--field` | `#FFFFFF` |
| `--glass-bg` | `rgba(255,255,255,0.62)` |
| `--glass-border` | `rgba(15,20,17,0.08)` |
| `--glass-shadow` | `0 1px 2px rgba(15,20,17,0.05), 0 8px 24px rgba(15,20,17,0.06)` |

### Checked contrast

| Pair | Dark | Light |
|---|---|---|
| Text on background | 16.1:1 | 17.4:1 |
| Muted on background | 7.7:1 | 6.0:1 |
| Green text on background | 6.3:1 | 6.0:1 |
| Text on sidebar glass (approx.) | 14.7:1 | n/a |
| `--on-green` on `--green` | 5.9:1 | 5.9:1 |
| Placeholder on field | 4.4:1 | 3.4:1 |

The placeholder is deliberately lighter than 4.5:1 so it doesn't look like entered text. It is a hint only; the field also has a real label (visually hidden).

### CSS starting point

```css
:root {
  --bg: #F7F7F5; --text: #0F1411; --muted: #5E5E63; --placeholder: #8A8A8F;
  --green: #1F6B47; --green-text: #1F6B47; --on-green: #F2F5F3;
  --line: rgba(15,20,17,0.07); --line-strong: rgba(15,20,17,0.14); --rule: rgba(31,107,71,0.45);
  --selected-bg: rgba(31,107,71,0.08); --selected-border: rgba(31,107,71,0.35);
  --field: #FFFFFF;
  --glass-bg: rgba(255,255,255,0.62); --glass-border: rgba(15,20,17,0.08);
  --glass-shadow: 0 1px 2px rgba(15,20,17,0.05), 0 8px 24px rgba(15,20,17,0.06);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0A0B0B; --text: #E8E8EA; --muted: #A1A1A6; --placeholder: #76767B;
    --green: #1F6B47; --green-text: #3FA36F; --on-green: #F2F5F3;
    --line: rgba(232,232,234,0.07); --line-strong: rgba(232,232,234,0.14); --rule: rgba(63,163,111,0.5);
    --selected-bg: rgba(31,107,71,0.28); --selected-border: rgba(63,163,111,0.55);
    --field: rgba(232,232,234,0.03);
    --glass-bg: rgba(24,26,25,0.55); --glass-border: rgba(232,232,234,0.12);
    --glass-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 24px rgba(0,0,0,0.35);
  }
}
```

If you add a manual theme toggle, put the same dark values under `[data-theme="dark"]` too.

## 3. Typography

Load from Google Fonts (or `next/font/google`):
- **Bodoni Moda**, weight 400, optical size axis on. Page and section titles only.
- **Jost**, weights 300, 400, 500. Everything else: UI text, labels, buttons, the wordmark, all numbers.

| Role | Font | Size | Weight | Notes |
|---|---|---|---|---|
| Page title ("all") | Bodoni Moda | 44px | 400 | line-height 1 |
| Section title (project name) | Bodoni Moda | 20px | 400 | |
| Task title | Jost | 14px | 400 | single line, ellipsis |
| Nav item, project item | Jost | 14px | 400 | |
| Input text | Jost | 15px | 400 | |
| Button | Jost | 13px | 500 | |
| Secondary labels ("open", "notes", tags) | Jost | 12–13px | 400 | `--muted` |
| Sidebar section label ("projects") | Jost | 12px | 400 | `--muted`, lowercase, normal tracking |
| Numbers (counts) | Jost | same as the text beside them | 300 | `font-variant-numeric: tabular-nums` |

Rules:
- Every number uses Jost Light (300) with tabular figures, in `--green-text` when it's the main count of the current view, otherwise `--muted`.
- Never use Bodoni for small text or numbers: its hairlines break up at small sizes.
- UI copy is lowercase ("all", "today", "done", "projects", "add oof", "+ new project"). Proper nouns in task and project names keep whatever the user typed.
- No letter-spacing tricks. Default tracking everywhere except the page title (`-0.01em` is fine).

## 4. Shape and spacing

| Thing | Value |
|---|---|
| Buttons, nav items, project items | radius 8px |
| Small tags | radius 6px |
| Add-task field | radius 12px |
| Sidebar panel | radius 16px |
| Checkbox | 16 × 16px, radius 4px, 1.5px border in `--green-text` |
| Project dot | 7 × 7px, radius 2px, `--green-text` |
| Nav and project item height | 40px |
| Task row min height | 52px, divider `1px solid var(--line)` |
| Clickable area of a checkbox | at least 32 × 44px |
| Primary button height | 44px |
| Add-task field height | 56px |
| Gap between project sections | 28px |
| Section heading to its rule | 10px padding below, `1px solid var(--rule)` |

## 5. Glass

Glass is used in one place: the floating sidebar.

```css
.sidebar {
  background: var(--glass-bg);
  border: 1px solid var(--glass-border);
  box-shadow: var(--glass-shadow);
  backdrop-filter: blur(24px) saturate(160%);
  -webkit-backdrop-filter: blur(24px) saturate(160%);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .sidebar { background: #141615; } /* light theme: #FFFFFF */
}
```

Rules:
- Never put glass behind task text or the task list. Lists sit on the plain page background.
- No coloured glows, gradients or light blobs in the background.

## 6. Layout (desktop)

- Page background `--bg`, full height.
- **Sidebar**: fixed, floating, inset 16px from the top, left and bottom; 248px wide; padding 26px 14px 16px; glass (section 5). Contents top to bottom, 30px apart:
  1. Lockup (section 1).
  2. Views: "all", "today", "done", each with a 16px line icon (list, sun, ticked box), label, and count on the right.
  3. "projects" label, then one row per project: square dot, name (ellipsis), count. Last row "+ new project".
  4. Pushed to the bottom: a divider, then a 28px square avatar (initials, radius 7px, `--selected-bg` background, `--green-text` text) and the email in `--muted`, with an ellipsis.
- **Main area**: starts 280px from the left, max-width 900px, padding 48px 48px 0. Top to bottom, 24px apart:
  1. Title row: page title ("all") and, beside it on the same baseline, the count ("37 open": number in `--green-text`, word in `--muted`).
  2. Add-task bar (section 7).
  3. Task list grouped by project (section 7).

## 7. Components

**Nav item (selected)**: background `--selected-bg`, 1px border `--selected-border`, text `--text`, count in `--green-text`.
**Nav item (default)**: transparent, 1px transparent border (so nothing shifts on select), text `--muted`.
**Project item**: like a default nav item, with a dot instead of an icon.

**Add-task bar**: 56px tall, radius 12px, `--field` background, 1px `--line-strong` border, padding 6px 6px 6px 18px. Inside, left to right: the input (placeholder "name the dread" in `--placeholder`, `opacity: 1`), three tags ("+ date", "+ project", "+ priority": 12px, `--muted`, 1px `--line` border, radius 6px, padding 3px 8px), then the primary button.

**Primary button** ("add oof"): `--green` background, `--on-green` text, 13px Jost 500, height 44px, padding 0 18px, radius 8px, no border.

**Section heading**: project name in Bodoni 20px, then "19 open" in 12px `--muted` (number in Jost Light), on one baseline; 1px `--rule` line underneath.

**Task row**: checkbox button, then the title (14px, one line, ellipsis); "notes" in 12px `--muted` at the right end if the task has notes. Divider below each row.

**Focus**: not drawn in the mockups. Use `outline: 2px solid var(--green-text); outline-offset: 2px` on `:focus-visible` for every interactive element. Never remove focus outlines.

**Icons**: thin line icons, 16px, stroke 1.3px, `currentColor`. No emoji, no filled icons.

## 8. Voice

Keep the existing tone: dry, a bit funny, lowercase.
- Placeholder: "name the dread"
- Add button: "add oof"
- Count: "37 open"
- Empty today (existing copy, keep): "today's clear." / "enjoy it. or go give something a due date."

## 9. Not designed yet (keep current structure, apply tokens, flag in your summary)

- The **today** and **done** screens. On done, rename the stats "last 7 days" and "last 30 days" (they are rolling windows) or switch them to calendar weeks and months.
- Task editing, notes, date, project and priority pickers.
- Empty states other than today.
- Login page: use the lockup, tokens and primary button; keep its layout.
- Mobile (under 760px): the floating sidebar needs a collapsed form. Until designed, stack it above the content as a normal (non-floating) block.
- A second layout option (top bar and floating add-task dock, called "D2") is planned but **out of scope**. Don't build it or a layout switch.

## 10. Checklist before you finish

- [ ] Old fonts, colours, borders and shadows removed
- [ ] Both themes work and pass the contrast table above
- [ ] No pill or circular shapes
- [ ] Glass only on the sidebar, with the fallback
- [ ] All numbers are Jost Light with tabular figures
- [ ] Logo files placed and favicon, apple touch and manifest icons wired up
- [ ] Focus outlines visible
- [ ] Summary lists every screen or state from section 9 you touched
