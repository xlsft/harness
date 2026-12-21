import { createRouterTransport } from '@connectrpc/connect'
import { markRaw } from 'vue'
import { vi } from 'vitest'
import { AccessTargetKind, CloudService, OperationState } from '~/gen/harness/cloud/v1/cloud_pb'
import { createServiceResolver } from '~~/modules/rpc/runtime/client'
import { MockTransport } from '~~/test/fixtures/transport'

function untilCancelled(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) resolve()
    else signal.addEventListener('abort', () => resolve(), { once: true })
  })
}

/** @returns A connected CloudService with distinct snapshots per server and role. */
export function createCloudConnection(name: string, manage = true) {
  const calls = { bind: vi.fn(), hosts: vi.fn(), update: vi.fn(), operation: vi.fn() }
  const transport = createRouterTransport((router) => {
    router.service(CloudService, {
      bindSession(request) {
        calls.bind(request)
        return { instanceId: request.instanceId, name }
      },
      getCatalog: () => ({ engines: [{ id: 'gvisor', name: 'gVisor', available: true }] }),
      async* watchInstances(_, ctx) {
        yield { instances: [{ id: name, name }] }
        await untilCancelled(ctx.signal)
      },
      async* watchHosts(_, ctx) {
        calls.hosts()
        yield { hosts: [{ id: 'local', name }] }
        await untilCancelled(ctx.signal)
      },
      async* watchInstanceMetrics(_, ctx) {
        yield { snapshot: true, samples: [{ measuredAt: '2026-01-01T00:00:00Z', ramBytes: 123n }] }
        yield { snapshot: false, samples: [{ measuredAt: '2026-01-01T00:00:05Z', ramBytes: 234n }] }
        await untilCancelled(ctx.signal)
      },
      listAccessTargets({ kind, pageToken }) {
        if (kind === AccessTargetKind.GROUP) return { targets: [{ id: 'team' }] }
        return pageToken ? { targets: [{ id: 'b' }] } : { targets: [{ id: 'a' }], nextPageToken: 'next' }
      },
      createInstance: () => ({ operationId: 'create', instanceId: 'new' }),
      prepareHost: () => ({ operationId: 'setup' }),
      updateInstance(request) {
        calls.update(request)
        return { operationId: 'operation' }
      },
      async* watchOperation({ operationId }, ctx) {
        calls.operation(operationId)
        yield { operationId, state: OperationState.PENDING }
        if (operationId === 'create') {
          await untilCancelled(ctx.signal)
          return
        }
        if (operationId === 'setup') {
          yield { operationId, state: OperationState.FAILED, failure: { code: 'ssh_failed' } }
          return
        }
        yield { operationId, state: OperationState.SUCCEEDED }
      }
    })
  })
  const source = new MockTransport()
  vi.spyOn(source.enterprise(), 'access').mockResolvedValue({ role: manage ? 'admin' : 'user', capabilities: manage ? ['cloud.hosts.manage', 'cloud.instances.create'] : [] })
  return { calls, source: markRaw(Object.assign(source, { rpc: createServiceResolver(transport) })) }
}
