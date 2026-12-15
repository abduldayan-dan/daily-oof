/**
 * Every user-facing string in the app, so the voice can be edited without
 * opening a component.
 *
 * Partially populated. Section 2 of the build brief moved capture's copy here;
 * the rest — empty states, nudges, egg lines, the sidebar — is still scattered
 * across components and lib/eggs.ts and comes over in its own pass. New copy
 * goes here from now on, so the pile stops growing.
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
