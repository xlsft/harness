import { create } from '@bufbuild/protobuf'
import { AttemptGroupSchema, AttemptState } from '~/gen/harness/agent/v1/agent_pb'

/** Local comparisons for the scripted agent transport. */
export class AttemptFixtures {
  private groups = new Map<string, ReturnType<AttemptFixtures['start']>>()
  private change = new EventTarget()

  start(id: string, prompt: string) {
    const group = create(AttemptGroupSchema, {
      id, prompt, keptIndex: -1,
      attempts: [0, 1].map(index => ({ index, sessionId: `${id}-${index}`, state: AttemptState.IDLE, branch: `attempt-${index}` }))
    })
    this.groups.set(id, group)
    return group
  }

  private get(id: string) {
    const group = this.groups.get(id)
    if (!group) throw new Error('Unknown group')
    return group
  }

  async* watch(id: string, signal: AbortSignal) {
    while (!signal.aborted) {
      const next = Promise.withResolvers<undefined>()
      const wake = () => next.resolve(undefined)
      this.change.addEventListener(id, wake, { signal, once: true })
      signal.addEventListener('abort', wake, { once: true })
      try {
        yield { group: this.get(id) }
        await next.promise
      } finally {
        this.change.removeEventListener(id, wake)
        signal.removeEventListener('abort', wake)
      }
    }
  }

  update(id: string, keep?: number) {
    const group = this.get(id)
    if (keep !== undefined) group.keptIndex = keep
    for (const attempt of group.attempts) {
      attempt.kept = attempt.index === group.keptIndex
      if (keep === undefined && !attempt.kept) attempt.state = AttemptState.DISCARDED
    }
    this.change.dispatchEvent(new Event(id))
    return { group }
  }
}
