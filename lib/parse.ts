/**
 * Natural-language capture: pull a date, a project and a priority flag out of
 * what was typed, and hand back the title with those words removed.
 *
 * Pure on purpose. It takes today's date as an argument rather than reading
 * the clock, so the same input always produces the same output and the whole
 * thing can be checked without mocking time.
 *
 * Three rules keep it from being surprising, because it runs on every
 * keystroke and its guesses are visible before anything is saved:
 *
 *   1. Whole words only. "monitor" is not Monday, "satellite" is not Saturday.
 *   2. First match wins, per kind. "move the fri meeting to mon" takes Friday
 *      and leaves "mon" alone in the title, rather than quietly eating both
 *      words and leaving you to wonder which one it believed.
 *   3. A bare "!" only. "ship it!" keeps its bang and stays unflagged; the
 *      flag is "ship it !", which is also how the brief writes it.
 */
import { shared as sharedCopy } from './copy'
import { addDaysISO, isoFromDate, toLocalDate, weekdayOf } from './dates'
import type { Project } from './types'

export type TokenKind = 'date' | 'project' | 'priority' | 'assignee'

/**
 * Somebody a task can be handed to: an active member of a shared list.
 *
 * Pending invitees are deliberately absent. They have no user id yet, so there
 * is nothing to write into assignee_id, and offering a name that cannot be
 * assigned would be a promise the database refuses to keep.
 */
export type Assignable = {
  userId: string
  /** What you type after the @: the local part of their email, lowercased. */
  handle: string
  /** What the chip says. */
  label: string
  projectId: string
  /** The person doing the typing, so `@me` has something to resolve to. */
  isSelf?: boolean
}

export type ParsedToken = {
  kind: TokenKind
  /** Exactly the characters matched, so the span can be cut from the title. */
  text: string
  start: number
  end: number
  /** What the chip says. */
  label: string
  /** A #name matching no existing project: saving creates it. */
  isNewProject?: boolean
}

export type Parsed = {
  /** What gets saved: the input with every matched span removed. */
  title: string
  dueDate: string | null
  projectId: string | null
  newProjectName: string | null
  priority: boolean
  /** Who it is for. Only ever set when the task lands in a shared list. */
  assigneeId: string | null
  tokens: ParsedToken[]
}

/* --- vocabularies --------------------------------------------------------- */

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tues: 2, tue: 2,
  wednesday: 3, weds: 3, wed: 3,
  thursday: 4, thurs: 4, thur: 4, thu: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
}

const MONTHS: Record<string, number> = {
  january: 0, jan: 0,
  february: 1, feb: 1,
  march: 2, mar: 2,
  april: 3, apr: 3,
  may: 4,
  june: 5, jun: 5,
  july: 6, jul: 6,
  august: 7, aug: 7,
  september: 8, sept: 8, sep: 8,
  october: 9, oct: 9,
  november: 10, nov: 10,
  december: 11, dec: 11,
}

/**
 * Longest first. Regex alternation is ordered, so without this "monday" would
 * match as "mon" and leave a stray "day" in the title.
 */
function alternation(words: string[]): string {
  return [...words].sort((a, b) => b.length - a.length).join('|')
}

const DAYS = alternation(Object.keys(WEEKDAYS))
const MONTHS_RE = alternation(Object.keys(MONTHS))

/**
 * One pass for every date shape. The leading (^|\s) and trailing lookahead are
 * the whole-word guard; the capture group is the phrase itself, so the span
 * can be located without the boundary character.
 */
const DATE_RE = new RegExp(
  '(^|\\s)(' +
    'next\\s+week' +
    `|next\\s+(?:${DAYS})` +
    `|(?:${MONTHS_RE})\\s+\\d{1,2}(?:st|nd|rd|th)?` +
    `|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS_RE})` +
    '|today|tonight|tomorrow|tmrw|tmr' +
    `|${DAYS}` +
  ')(?=\\s|$)',
  'gi',
)

/** #acme, #acme-web, #q4. Unicode letters so a non-English name still works. */
const PROJECT_RE = /(^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu

/** A bare exclamation mark, standing on its own. */
const PRIORITY_RE = /(^|\s)(!)(?=\s|$)/g

/** @areej, @me. Dots allowed, so @first.last works for a full email handle. */
const ASSIGNEE_RE = /(^|\s)@([\p{L}\p{N}][\p{L}\p{N}._-]*)/gu

/* --- date resolution ------------------------------------------------------ */

/** Next occurrence of `weekday`, counting today as a match. */
function onOrAfter(todayIso: string, weekday: number): string {
  const ahead = (weekday - weekdayOf(todayIso) + 7) % 7
  return addDaysISO(todayIso, ahead)
}

/**
 * Resolve a matched date phrase to 'YYYY-MM-DD', or null if it turns out not
 * to be a real date after all ("feb 30").
 *
 * The weekday rules, stated plainly because they are the ones people argue
 * about: a bare "fri" on a Friday means today, not a week away. "next fri" is
 * always seven days past that, so on a Friday it is the Friday after this one.
 */
function resolveDate(phrase: string, todayIso: string): string | null {
  const text = phrase.trim().toLowerCase().replace(/\s+/g, ' ')

  if (text === 'today' || text === 'tonight') return todayIso
  if (text === 'tomorrow' || text === 'tmr' || text === 'tmrw') {
    return addDaysISO(todayIso, 1)
  }
  if (text === 'next week') return addDaysISO(todayIso, 7)

  if (text.startsWith('next ')) {
    const weekday = WEEKDAYS[text.slice(5)]
    if (weekday === undefined) return null
    return addDaysISO(onOrAfter(todayIso, weekday), 7)
  }

  if (text in WEEKDAYS) return onOrAfter(todayIso, WEEKDAYS[text])

  // "dec 20" / "20 dec" / "dec 20th", in either order.
  const words = text.split(' ')
  const monthWord = words.find((w) => w in MONTHS)
  const dayWord = words.find((w) => /^\d{1,2}(st|nd|rd|th)?$/.test(w))
  if (monthWord === undefined || dayWord === undefined) return null

  const month = MONTHS[monthWord]
  const day = Number(dayWord.replace(/\D/g, ''))
  if (day < 1 || day > 31) return null

  const base = toLocalDate(todayIso)
  let candidate = new Date(base.getFullYear(), month, day)

  // Rolls over for an impossible day, so "feb 30" would silently become
  // 2 March. Reject it instead and leave the words in the title.
  if (candidate.getMonth() !== month) return null

  // A month already gone means next year. Someone typing "jan 5" in December
  // means the January that is three weeks away, not the one eleven months back.
  if (isoFromDate(candidate) < todayIso) {
    candidate = new Date(base.getFullYear() + 1, month, day)
  }
  return isoFromDate(candidate)
}

/* --- project matching ----------------------------------------------------- */

/**
 * Compare on letters and digits alone, so #acme-web finds "Acme Web" and
 * #q4 finds "Q4.". Without this, # would only ever work for single-word
 * project names, which is most of them but not all.
 */
function squash(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

/* --- the parse ------------------------------------------------------------ */

/** Tag labels read as the thing itself, not as a restatement of the input. */
function dateLabel(iso: string, todayIso: string): string {
  if (iso === todayIso) return 'today'
  if (iso === addDaysISO(todayIso, 1)) return 'tomorrow'

  const date = toLocalDate(iso)
  const withinAWeek = iso <= addDaysISO(todayIso, 6)
  if (withinAWeek) {
    return date.toLocaleDateString(undefined, { weekday: 'long' }).toLowerCase()
  }
  return date
    .toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
    .toLowerCase()
}

export function parseCapture(
  input: string,
  projects: Project[],
  todayIso: string,
  /** Tokens the user clicked to dismiss, keyed by `${kind}:${lowercased text}`. */
  dismissed: ReadonlySet<string> = new Set(),
  /** Everyone assignable, across every shared list. Filtered by project below. */
  assignable: readonly Assignable[] = [],
  /**
   * The list this will land in if the text does not name one — the project
   * page you are standing on, or the one picked in the capture bar.
   *
   * Without it, typing "@areej" inside a shared list resolves against nothing,
   * because the project is inherited from the view rather than written as a
   * #tag. The chip would never appear even though the assignment would save,
   * and in this capture bar a chip is the confirmation step.
   */
  contextProjectId: string | null = null,
): Parsed {
  const tokens: ParsedToken[] = []

  let dueDate: string | null = null
  let projectId: string | null = null
  let newProjectName: string | null = null
  let priority = false
  let assigneeId: string | null = null

  const key = (kind: TokenKind, text: string) =>
    `${kind}:${text.trim().toLowerCase()}`

  // --- date: first resolvable match wins
  for (const match of input.matchAll(DATE_RE)) {
    const phrase = match[2]
    const start = match.index + match[1].length
    const iso = resolveDate(phrase, todayIso)
    if (iso === null) continue
    if (dismissed.has(key('date', phrase))) continue

    dueDate = iso
    tokens.push({
      kind: 'date',
      text: phrase,
      start,
      end: start + phrase.length,
      label: dateLabel(iso, todayIso),
    })
    break
  }

  // --- project: first match wins
  for (const match of input.matchAll(PROJECT_RE)) {
    const name = match[2]
    const start = match.index + match[1].length
    const whole = `#${name}`
    if (dismissed.has(key('project', whole))) continue

    const existing = projects.find((p) => squash(p.name) === squash(name))
    if (existing) {
      projectId = existing.id
    } else {
      newProjectName = name
    }

    tokens.push({
      kind: 'project',
      text: whole,
      start,
      end: start + whole.length,
      label: existing ? existing.name : name,
      isNewProject: !existing,
    })
    break
  }

  // --- assignee: first match wins
  //
  // Resolved after the project, and only against that project's members,
  // because @areej means nothing until we know which list it lands in. A name
  // that matches nobody there is left in the title rather than quietly
  // dropped: a task that silently lost "@sarmad" would read as a bug, and the
  // capture bar says so instead.
  for (const match of input.matchAll(ASSIGNEE_RE)) {
    const name = match[2]
    const start = match.index + match[1].length
    const whole = `@${name}`
    if (dismissed.has(key('assignee', whole))) continue
    const landsIn = projectId ?? contextProjectId
    if (!landsIn) break

    const here = assignable.filter((person) => person.projectId === landsIn)
    const found =
      squash(name) === 'me'
        ? here.find((person) => person.isSelf)
        : here.find((person) => squash(person.handle) === squash(name))
    if (!found) break

    assigneeId = found.userId
    tokens.push({
      kind: 'assignee',
      text: whole,
      start,
      end: start + whole.length,
      label: found.isSelf ? sharedCopy.assignSelf : found.label,
    })
    break
  }

  // --- priority: first match wins
  for (const match of input.matchAll(PRIORITY_RE)) {
    const start = match.index + match[1].length
    if (dismissed.has(key('priority', '!'))) continue

    priority = true
    tokens.push({
      kind: 'priority',
      text: '!',
      start,
      end: start + 1,
      label: 'priority',
    })
    break
  }

  return {
    title: stripSpans(input, tokens),
    dueDate,
    projectId,
    newProjectName,
    priority,
    assigneeId,
    tokens: tokens.sort((a, b) => a.start - b.start),
  }
}

/**
 * Cut every matched span out of the input and tidy what is left.
 *
 * Spans are removed back to front so the earlier ones keep their indices, and
 * the double spaces left behind by a mid-sentence match are collapsed.
 */
function stripSpans(input: string, tokens: ParsedToken[]): string {
  let out = input
  for (const token of [...tokens].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, token.start) + out.slice(token.end)
  }
  return out.replace(/\s+/g, ' ').trim()
}

/* --- pasting a list ------------------------------------------------------- */

/** Bullets and numbering people paste in from notes, docs and tickets. */
const BULLET_RE = /^\s*(?:[-*•–—+]|\(?\d{1,3}[.)])\s+/

/**
 * Strip markers until none are left. Pasting a numbered list out of one doc
 * and into another often doubles them up ("- 2. write the thing"), and a task
 * that keeps a stray "2." in its title is the kind of mess you only notice
 * three weeks later.
 *
 * Bounded rather than a bare while, so no input can spin here.
 */
function stripMarkers(line: string): string {
  let out = line
  for (let i = 0; i < 3 && BULLET_RE.test(out); i += 1) {
    out = out.replace(BULLET_RE, '')
  }
  return out
}

/**
 * Split pasted text into task lines, or null if it is not a list.
 *
 * Null means "paste normally". One line, or one line plus blanks, is somebody
 * pasting a task title, and interrupting that with a confirmation dialog would
 * be worse than useless.
 */
export function splitPastedList(text: string): string[] | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => stripMarkers(line).trim())
    .filter(Boolean)

  return lines.length >= 2 ? lines : null
}

/**
 * True when a line is nothing but a #project tag: a header over the list
 * rather than a task in it.
 */
export function isProjectHeader(line: string, projects: Project[]): boolean {
  const parsed = parseCapture(line, projects, '1970-01-01')
  return (
    parsed.title === '' &&
    parsed.tokens.length === 1 &&
    parsed.tokens[0].kind === 'project'
  )
}
