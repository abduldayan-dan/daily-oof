/**
 * Every user-facing string in the app, so the voice can be edited without
 * opening a component.
 *
 * Everything the reader sees lives here: capture, the views and their empty
 * states, rot and its roasts, the graveyard, the sweep, the project cockpit,
 * wrapped, the reactions and the sign-in screens.
 *
 * Two things are deliberately not here. Error messages built from a database
 * driver's own text stay next to the call that produced them, under `errors`
 * below, because the useful half of the sentence comes from Postgres. And
 * aria-labels that name a specific task ("Complete \"x\"") are built in the
 * row, since they are assembled from data rather than written.
 *
 * Voice: lowercase, dry, aimed at the task or at you. Never at anyone else.
 */

export const capture = {
  /**
   * Rendered on the server too, so the first value must match on both sides.
   * The hour-aware sets are swapped in after mount — reading the clock during
   * render would mismatch whenever server and browser disagree about the time.
   */
  promptsDefault: ['name the dread', 'what are you avoiding?', 'go on, admit it'],
  promptsNight: ['go home', 'this can wait until tomorrow', 'still up?'],
  promptsEvening: ['still here?', 'one more, then?', "what's left?"],
  promptsAfternoon: ['name the dread', "what's nagging you?", 'what are you avoiding?'],

  /** Escalates each time Enter lands on an empty field. */
  emptyNags: [
    'nothing?',
    'still nothing',
    'take your time',
    'we can do this all day',
    'fine. i can wait.',
  ],

  submit: 'add oof',
  srLabel: 'new task',
  /** The "no project" option in both capture's picker and the row editor. */
  noProject: 'no project',
  notesPlaceholder: 'notes',

  /** Shown when everything typed was a tag and no title survived. */
  allTagsNoTitle: 'that is all tags and no task.',
  duplicate: 'you already said that.',

  /** The parsed-token chips. Click one to put its words back in the title. */
  tagDismissHint: 'click to keep as text',
  newProjectTag: (name: string) => `new project · ${name}`,

  /** The paste-a-list preview. */
  listHeading: (n: number) => `${n} lines. ${n} oofs?`,
  listConfirm: (n: number) => `add all ${n}`,
  listCancel: 'nevermind',
  listProjectNote: (name: string) => `all of them going to ${name}`,

  /** Press N anywhere to land here. */
  shortcutHint: 'press n',
} as const

export const errors = {
  saveTask: (title: string, reason: string) =>
    `Could not save "${title}" — ${reason}`,
  saveTasks: (reason: string) => `Could not save those — ${reason}`,
  createProject: (name: string, reason: string) =>
    `Could not create the project "${name}" — ${reason}`,
} as const

/* --- Rot ------------------------------------------------------------------ */

/**
 * A bank per stage. `{days}` and `{title}` are filled in before display.
 *
 * House rule, and it is not negotiable: a roast aims at the task or at you.
 * Never at a client, a colleague, or whoever the task mentions. "sara still
 * hasn't replied" is out; "this one's been waiting on sara for a month" is
 * about the task and is fine.
 *
 * The first two lines of each stage are the brief's. The rest are in the same
 * voice and exist so the same line does not come back on every rotting task.
 */
export const roasts = {
  stale: [
    "{days} days. it's getting comfortable.",
    "this one's starting to smell.",
    '{days} days of being looked at and left alone.',
    'still here. still unloved.',
  ],
  rotting: [
    '{days} days. it has a name now.',
    'this task has seen things.',
    '{days} days. it has opinions about you.',
    'it has stopped asking.',
  ],
  dying: [
    "{days} days. it's writing its will.",
    "at this point it's a lifestyle.",
    '{days} days. it came with the furniture.',
    'this is not a task anymore. this is a tenant.',
  ],
} as const

export const rot = {
  /** The age label in the row. Deliberately terse: "4d", not "4 days ago". */
  age: (days: number) => `${days}d`,

  /** Shown once, ever, the first time anything goes stale. */
  explainerTitle: 'things rot here.',
  explainer:
    'leave a task alone for three days and it starts to age. touch it and it goes back to fresh.',
} as const

/* --- The graveyard -------------------------------------------------------- */

export const graveyard = {
  navLabel: 'graveyard',
  title: 'graveyard',
  count: (n: number) => `${n} buried`,

  empty: 'nobody has died yet.',
  emptyHint: 'delete something. it comes here, not to the void.',

  /** The toast after a bury. Undo is the only way back without a visit. */
  buried: (title: string) => `buried "${title}".`,
  undo: 'bring it back',
  undone: 'back from the dead.',

  epitaph: (title: string, days: number) =>
    `here lies "${title}". died after ${days} ${days === 1 ? 'day' : 'days'} of neglect. it believed in you.`,

  lived: (days: number) => `lived ${days} ${days === 1 ? 'day' : 'days'}`,
  diedOn: (date: string) => `buried ${date}`,

  resurrect: 'resurrect',
  resurrected: (title: string) => `"${title}" is back, and fresh.`,

  handOff: 'hand off',
  handOffTitle: 'hand it to someone',
  handOffName: 'who gets it?',
  handOffNamePlaceholder: 'a name',
  handOffNote: 'anything they should know?',
  handOffNotePlaceholder: 'optional',
  handOffConfirm: 'hand it over',
  handOffCancel: 'keep it',
  handOffNeedsName: 'it needs a name. somebody has to own it.',
  handedOff: (name: string) => `handed to ${name}. not your problem now.`,

  /** The only confirm dialog in the app. */
  forever: 'delete forever',
  foreverTitle: (title: string) => `delete "${title}" forever`,
  foreverWarning:
    'this one does not come back. no graveyard, no undo, no record in wrapped.',
  foreverConfirm: 'yes, forever',
  foreverCancel: 'not yet',
  foreverDone: 'gone. properly gone.',
} as const

/* --- The weekly sweep ----------------------------------------------------- */

export const sweep = {
  navLabel: 'sweep',
  title: 'the sweep',
  /** The sidebar count. Not a notification — it waits until you open it. */
  verdictCount: (n: number) => `${n} need a verdict`,
  verdictCountOne: 'one needs a verdict',

  empty: 'nothing to judge. suspicious.',
  emptyHint: 'nothing has been sitting for two weeks. keep it that way.',

  progress: (done: number, total: number) => `${done} of ${total}`,
  keep: 'keep',
  reschedule: 'reschedule',
  bury: 'bury',
  skipHint: 'k keep · r reschedule · b bury',
  rescheduleHint: 'pick a day, or esc to back out',

  doneTitle: 'swept.',
  /** Reads as a sentence, however many of the three actually happened. */
  tally: (kept: number, rescheduled: number, buried: number) => {
    const parts: string[] = []
    if (kept) parts.push(`kept ${kept}`)
    if (rescheduled) parts.push(`rescheduled ${rescheduled}`)
    if (buried) parts.push(`buried ${buried}`)
    if (parts.length === 0) return 'you looked at all of them and did nothing.'
    return parts.join(', ') + '.'
  },
  doneHint: 'that is the list. go and be free.',
} as const

/* --- The project cockpit -------------------------------------------------- */

export const cockpit = {
  statusPlaceholder: 'where does this actually stand?',
  statusEmpty: 'no status. nobody knows what is happening here.',
  statusUpdated: (days: number) =>
    days === 0 ? 'updated today' : days === 1 ? 'updated yesterday' : `updated ${days} days ago`,
  statusNever: 'never updated',
  statusSave: 'save',

  openHeading: 'open',
  openEmpty: 'nothing open. enjoy it.',

  handedHeading: 'handed off',
  handedLine: (name: string, days: number) =>
    `${name} has had it ${days === 0 ? 'since today' : days === 1 ? 'for a day' : `for ${days} days`}`,
  takeBack: 'take it back',
  takenBack: 'yours again. sorry.',

  doneHeading: 'done',
  doneEmpty: 'nothing finished here yet.',
  doneSearch: 'search what you finished',
  /** Week headings in the done record. */
  thisWeek: 'this week',
  lastWeek: 'last week',
  weekOf: (date: string) => `week of ${date}`,

} as const

/* --- Fun ------------------------------------------------------------------ */

export const fun = {
  killsThisWeek: (n: number) => `killed this week: ${n}`,
  muteOn: 'sound off',
  muteOff: 'sound on',

  wrapped: {
    navLabel: 'wrapped',
    kicker: 'oof wrapped',
    open: 'see your wrapped',
    title: (month: string) => `${month}, wrapped`,
    empty: (month: string) => `nothing happened in ${month}.`,
    emptyHint: 'no kills, no burials. a quiet month, or a dishonest one.',

    killed: 'killed',
    buried: 'buried',
    resurrected: 'brought back',

    longestRotting: 'longest rotting',
    longestRottingValue: (title: string, days: number) => `${title} — ${days} days`,
    mostDodged: 'most dodged project',
    longestWait: 'longest handoff wait',
    longestWaitValue: (name: string, days: number) =>
      `${name}, ${days} ${days === 1 ? 'day' : 'days'} and counting`,

    none: '—',
    /** Names are hidden by default: these may be client names. */
    reveal: 'show names',
    hide: 'hide names',
    hidden: 'hidden',
    shareHint: 'names are hidden. this is safe to screenshot.',
    revealedHint: 'names are showing. check before you share this.',
  },
} as const

/* --- Navigation ----------------------------------------------------------- */

export const nav = {
  all: 'all',
  today: 'today',
  done: 'done',
  projects: 'projects',
  newProject: 'new project',

  /** The collapsed section holding the graveyard, the sweep and wrapped. */
  theRest: 'the rest',
  theRestExpand: 'Show the graveyard, the sweep and wrapped',
  theRestCollapse: 'Hide the graveyard, the sweep and wrapped',
  theRestPending: (n: number) =>
    n === 1 ? 'one task needs a verdict' : `${n} tasks need a verdict`,
  newProjectPlaceholder: 'project name',

  theme: (theme: string) => `theme: ${theme}`,
  themeLabel: (theme: string) => `Theme: ${theme}. Change it.`,
  signOut: 'sign out',

  projectDelete: 'delete',
  projectDeleteConfirm: 'yes, delete',
  projectDeleteCancel: 'keep it',
  projectDeleteWarning: (name: string) =>
    `delete “${name}”? its tasks are kept and simply lose their project.`,
  projectSave: 'save',

  /** The fixed shared-oofs section. Not a folder you make — always there. */
  sharedOofs: 'shared oofs',
  sharedOofsExpand: 'Show your shared oofs',
  sharedOofsCollapse: 'Hide your shared oofs',
  newSharedOof: 'new shared oof',
  newSharedOofPlaceholder: 'name it',
  newSharedOofHint: 'enter to create, then invite',
  newActivity: 'new activity',
  newActivityLabel: 'something new since you last looked',
} as const

/* --- The views ------------------------------------------------------------ */

export const views = {
  /** The word after the count in the header. */
  countOpen: 'open',
  countSurvived: 'survived',
  countBuried: 'buried',
  countAwaiting: 'awaiting a verdict',
  countLifetime: 'finished, all time',

  /** Say what to do next, never "nothing here". */
  empty: {
    all: {
      title: 'nothing here. suspicious.',
      hint: "type it up top. we both know there's something.",
    },
    today: {
      title: "today's clear.",
      hint: 'enjoy it, or go give something a due date.',
    },
    done: {
      title: 'nothing finished yet.',
      hint: "bold strategy. let's see how it plays out.",
    },
    project: {
      title: "this one's empty.",
      hint: 'add something before anyone notices.',
    },
  },

  /**
   * Shown only when you emptied the view yourself, just now. Arriving at an
   * empty list is not an achievement; clearing one is.
   */
  cleared: {
    all: {
      title: 'zero oofs. remarkable.',
      hint: 'nothing left on the list. this is as good as it gets.',
    },
    today: {
      title: 'today is beaten.',
      hint: 'genuinely, go outside.',
    },
    project: {
      title: 'project cleared.',
      hint: 'someone has been suspiciously productive.',
    },
  },

  noMatch: {
    title: 'nothing matches that.',
    hint: 'try a shorter word, or clear the search.',
  },

  /** The Done view's search, which takes the capture bar's slot. */
  search: 'search what you finished',
  searchLabel: 'Search completed tasks',
  searchClear: 'clear',

  /** The counting-up panel on Done. */
  doneHeadline: {
    nothing: 'nothing finished yet',
    quiet: 'quiet week, but it all still counts',
    lots: 'genuinely, that is a lot',
    good: 'look at you go',
    some: 'chipping away at it',
  },
  statWeek: 'this week',
  /** Thirty days is not a month, and labelling it one was the old bug. */
  statMonth: 'last 30 days',
  statAllTime: 'all time',
} as const

/* --- Reactions and eggs --------------------------------------------------- */

export const reactions = {
  /** Past a certain pile of overdue, encouragement stops landing. */
  avalancheWorst: "it's fine. everything's fine.",
  avalanche: (count: number) => `${count} overdue. no notes.`,

  quick: 'that was quick.',
  tookDays: (days: number) => `that one took ${days} ${days === 1 ? 'day' : 'days'}.`,
  oldestSubtitle: 'the oldest thing on your list. gone.',
  oldestKicker: 'finally',

  undoHint: 'changed your mind?',
  reordered: 'tidied up the ordering. try that again.',

  milestoneKicker: 'milestone',
  milestone: (n: number) => `${n} oofs survived.`,
  milestoneSubtitle: 'that is a lot of things you did not want to do.',

  comboKicker: 'combo',
  combo: (n: number) => `${n} in a row.`,
  comboSubtitle: 'somebody is on a tear.',

  allClearKicker: 'all clear',
  allClear: 'nothing left.',
  allClearSubtitle: 'the whole list. gone.',

  eggKicker: 'easter egg',
  focusOn: 'focus mode.',
  focusOnSubtitle: 'just you and the oofs. esc brings the sidebar back, or do that again.',
  focusOff: 'everything back.',
  focusOffSubtitle: 'the sidebar returns.',

  anniversaryKicker: 'anniversary',
  anniversary: (years: number) =>
    years === 1 ? 'one year of oofs.' : `${years} years of oofs.`,
  anniversarySubtitle: (n: number) => `${n} finished so far.`,

  morningKicker: 'good morning',
  morningSubtitle: 'a fresh set of oofs.',

  signOutKicker: 'signing out',
  signOut: 'see you tomorrow.',

  takeoverDismiss: 'click to dismiss',
} as const

/* --- Signing in ----------------------------------------------------------- */

export const auth = {
  tagline: 'the things you’re putting off, neatly listed.',
  signIn: 'continue with google',
  signingIn: 'redirecting…',

  notAllowedTitle: 'not on the list.',
  /** Name the domain. Somebody who used a personal account should see why. */
  notAllowedDomains: (domains: string[]) =>
    `daily oof is ${domains.map((d) => `@${d}`).join(' / ')} only.`,
  notAllowedNoDomains: 'that account is not on the list.',
  notAllowedTail: 'we’ve signed you out of the one you just used.',
  notAllowedAction: 'try your work account',
} as const

/**
 * Shared lists: inviting, assigning, and the invitation itself.
 *
 * Same lowercase voice as the rest. Nothing here congratulates anybody for
 * being given work.
 */
export const shared = {
  // --- the shared list, and the panel that invites to it -----------------
  kicker: 'shared oof',
  share: 'invite',
  shareLabel: (name: string) => `Invite to “${name}”`,
  shareHeading: "who's in on this?",
  shareSub: 'misery loves company. pick it carefully.',
  sharedWith: (n: number) => (n === 1 ? 'just you, for now' : `${n} people`),
  shareHint:
    'no emails get sent. tell them yourself, and they\u2019ll get the invitation next time they open oof.',
  invitePlaceholder: 'their work email',
  inviteSend: 'add',
  inviteSending: 'adding…',
  invitePending: "invited, hasn't opened oof yet",
  inviteOwner: 'owner',
  inviteRemove: 'remove',
  inviteRemoveLabel: (who: string) => `Remove ${who} from this list`,
  inviteRemoveWarning: (who: string) =>
    `remove ${who}? what they wrote stays. anything assigned to them comes loose.`,
  inviteRemoveConfirm: 'yes, remove',
  inviteRemoveCancel: 'keep them',
  inviteBadEmail: 'that does not look like an email address.',
  inviteNotArbisoft: 'oof only lets arbisoft accounts in, so that invite would never arrive.',
  inviteAlready: 'they are already on this list.',
  inviteSelf: 'you are already here.',
  inviteFailed: 'could not send that invite',

  // --- assigning ---------------------------------------------------------
  assignTo: (who: string) => `for ${who}`,
  assignedToYou: 'yours',
  assignNobody: 'nobody yet',
  assignUnknown: 'someone who left',
  assignSelf: 'me',
  assignHint: 'type @ to hand it to somebody',
  assignNotMember: (who: string) => `${who} is not on this list.`,
  assignFailed: 'could not hand that over',
  fromList: (name: string) => name,
  addedBy: (who: string) => `added by ${who}`,
  addedByYou: 'added by you',

  // --- a shared list with nothing in it yet ------------------------------
  emptyTitle: 'nothing to dread yet.',
  emptyHint: 'add the first oof up top. type @name to hand it straight to them.',
  capturePlaceholder: 'what are you avoiding together?',
  captureAssign: '@ assign',

  // --- notes -------------------------------------------------------------
  notes: 'notes',
  notesOpen: (n: number) =>
    n === 0 ? 'say something' : n === 1 ? '1 note' : `${n} notes`,
  /** On a shared row, where it is a fact about the task rather than a prompt. */
  notesCount: (n: number) =>
    n === 0 ? 'no notes' : n === 1 ? '1 note' : `${n} notes`,
  notesPlaceholder: 'say something',
  notesSend: 'add',
  notesEmpty: 'nothing said yet.',
  notesDelete: 'delete',
  notesDeleteLabel: 'Delete this note',
  notesFailed: 'could not add that note',
  notesYou: 'you',
  notesCopy: 'Copy notes',
  notesCopied: 'copied',

  // --- the invitation ----------------------------------------------------
  // Shown once per list, per member. The owner never sees it.
  inviteKicker: 'you are cordially invited to',
  inviteBody: (owner: string) => `${owner} made a list especially for you.`,
  inviteMuted: 'misery loves company. dress code: dread.',
  inviteAccept: 'accept the dread',
  inviteDismiss: "pretend i didn't see this",
  inviteDialogLabel: (name: string) => `Invitation to ${name}`,
} as const
