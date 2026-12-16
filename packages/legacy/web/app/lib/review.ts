/** Inline comment attached to one side of a diff. */
export interface DiffComment {
  id: string
  path: string
  // Line in the new file (old file for removed lines), and which side it is on.
  line: number
  side: 'new' | 'old'
  // Index of the hunk in this diff: line numbers repeat when several edits of one file are shown together.
  hunk: number
  // The line's diff sign: '+' added, '-' removed, ' ' context.
  sign: '+' | '-' | ' '
  code: string
  text: string
  // Posted to the agent (the diff pane sends each comment as soon as it is saved).
  sent?: boolean
  // The conversation on this line: what the user wrote and the exact message that carried it.
  thread?: { text: string, message: string }[]
}

/** User message and the response attached to its review thread. */
export interface ThreadEntry {
  text: string
  // The agent's answer to that message; null while it has not been delivered yet (queued).
  reply: { text: string, streaming: boolean } | null
}
