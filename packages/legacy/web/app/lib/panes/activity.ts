const ACTIVITY_SUCCESS = { name: 'check', class: 'text-ok' } as const
const ACTIVITY_FAILURE = { name: 'x', class: 'text-bad' } as const
const ACTIVITY_STOPPED = { name: 'x', class: 'text-muted' } as const
const ACTIVITY_AGENT = { name: 'ai', class: 'text-accent' } as const

/** Icon, color and motion for each activity summary. Only tasks and workflows spin. */
export const activityIcons = {
  work: {
    running: { name: 'loading', class: 'text-accent', spin: true },
    done: ACTIVITY_SUCCESS,
    finished: ACTIVITY_SUCCESS,
    failed: ACTIVITY_FAILURE,
    stopped: ACTIVITY_STOPPED,
    interrupted: ACTIVITY_STOPPED
  },
  agent: {
    running: ACTIVITY_AGENT,
    queued: ACTIVITY_AGENT,
    finished: ACTIVITY_SUCCESS,
    failed: ACTIVITY_FAILURE,
    stopped: ACTIVITY_FAILURE,
    interrupted: ACTIVITY_FAILURE
  }
} as const
