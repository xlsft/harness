import type { SessionState, SubagentVM, TaskVM } from './types'

/** Read live work in session order. Missing references do not contribute to activity counts. */
export const sessionActivity = {
  resolveAgents(session: SessionState) {
    return session.subagentOrder.map(id => session.subagents[id]).filter(agent => agent !== undefined)
  },
  resolveTasks(session: SessionState) {
    return session.taskOrder.map(id => session.tasks[id]).filter(task => task !== undefined)
  },
  isRunning(item: SubagentVM | TaskVM | undefined) {
    return item?.state === 'running' || item?.state === 'queued'
  },
  resolvePort(task: TaskVM) {
    const port = task.tail.match(/localhost:(\d+)/)?.[1]
    return port && `:${port}`
  }
}
