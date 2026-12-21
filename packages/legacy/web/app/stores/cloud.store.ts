import type { MessageInitShape } from '@bufbuild/protobuf'
import { Code, ConnectError } from '@connectrpc/connect'
import { defineStore } from 'pinia'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import {
  AccessTargetKind, CloudService, OperationState, type AccessTarget, type GetCatalogResponse,
  type Instance, type Host, type Usage, type GetInstanceLimitsRequestSchema,
  type InspectHostKeyRequestSchema,
  type PrepareHostRequestSchema, type PreparedHost,
  type RemoveHostRequestSchema,
  type AddHostRequestSchema,
  type PlanDisableHostRequestSchema,
  type PlanReinstallRequestSchema,
  type ConfirmPlanRequestSchema,
  type CreateInstanceRequestSchema, type UpdateInstanceRequestSchema, type DeleteInstanceRequestSchema, type UpdateHostRequestSchema
} from '~/gen/harness/cloud/v1/cloud_pb'
import { useSessionClient } from '~/lib/session/client'
import { useAccessStore } from '~/stores/access.store'
import { tt } from '~~/modules/locales/runtime'

const CLOUD_HISTORY_MS = 3600000
const CLOUD_RETRY_MS = 1000
const CLOUD_PAGE_SIZE = 100

type Operation = {
  id: string
  name: string
  instanceId?: string
  engineId?: string
  local?: boolean
  prepared?: PreparedHost
  error?: string
}

function message(cause: unknown) {
  const error = ConnectError.from(cause)
  if (error.rawMessage === 'live_limits_rejected') return tt('The instance could not apply these limits. Check current memory usage.')
  switch (error.rawMessage) {
    case 'remove_failed': return tt('Could not uninstall Hypervisor. Check the service and any remaining guest files.')
    case 'wrong_server': return tt('Could not verify that SSH connects to this server. Check the address and try again.')
    case 'ssh_failed': return tt('SSH verification or login failed. Check the host key and credentials.')
    case 'bootstrap_failed': return tt('Hypervisor installation failed. Check the server requirements and try again.')
    case 'host_registered': return tt('This host is already registered or being prepared.')
    case 'host_unavailable': return tt('Hypervisor is unavailable. Check the service and access to port 9443.')
    case 'prepare_interrupted': return tt('Host setup was interrupted. Verify the SSH fingerprint again.')
    case 'transfer_unreachable': return tt('The SSH transfer check failed. No instances were stopped.')
    case 'transfer_failed': return tt('The transfer failed. The original instances are running on the source host.')
    case 'reinstall_failed': return tt('System reinstall failed. Check the instance before retrying.')
    case 'install_failed': return tt('Software installation failed. Some packages may already be installed.')
  }
  switch (error.code) {
    case Code.PermissionDenied: return tt('You do not have permission to perform this action.')
    case Code.ResourceExhausted: return tt('No host has room for another machine. Check the Hosts tab or reduce existing limits.')
    case Code.Aborted: return tt('The configuration changed. Reopen settings and try again.')
    case Code.Unimplemented: return tt('Cloud machines are unavailable on this server.')
    case Code.Unavailable:
    case Code.Unauthenticated:
    case Code.Canceled: return tt('Not connected')
    default: return tt('Cloud operation failed. Please try again.')
  }
}

function retryable(cause: unknown) {
  return [Code.Unavailable, Code.DeadlineExceeded, Code.Unknown].includes(ConnectError.from(cause).code)
}

function wait(signal: AbortSignal, ms: number) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done, { once: true })
  })
}

/** Owns the CloudService snapshots and operations for the active server connection. */
export const useCloudStore = defineStore('cloud', () => {
  const { client, session } = useSessionClient()
  const access = useAccessStore()
  const api = () => client().rpc(CloudService)
  const state = ref<{ error?: string, metricsError?: string, busy?: boolean, connected?: boolean }>({})
  const catalog = shallowRef<GetCatalogResponse>()
  const operations = ref<Operation[]>([])
  const environments = shallowRef<Instance[]>()
  const instances = shallowRef<Instance[]>([])
  const hosts = shallowRef<Host[]>([])
  const users = shallowRef<AccessTarget[]>([])
  const groups = shallowRef<AccessTarget[]>([])
  const samples = shallowRef<Usage[]>([])
  const canManageHosts = computed<boolean>(() => access.can('cloud.hosts.manage'))
  const canCreate = computed<boolean>(() => access.can('cloud.instances.create'))
  let preload: AbortController | undefined
  let scope: AbortController | undefined
  let metrics: AbortController | undefined
  let directory: Promise<void> | undefined
  let readers = 0

  function active() {
    if (!scope || scope.signal.aborted) throw new ConnectError('Disconnected', Code.Canceled)
    return scope.signal
  }

  function reset() {
    scope?.abort()
    metrics?.abort()
    scope = metrics = directory = undefined
    state.value = {}
    catalog.value = undefined
    instances.value = []
    hosts.value = []
    users.value = []
    groups.value = []
    samples.value = []
  }

  async function follow(signal: AbortSignal) {
    let attempt = 0
    while (!signal.aborted) {
      const controller = new AbortController()
      const stop = () => controller.abort()
      signal.addEventListener('abort', stop, { once: true })
      const options = { signal: controller.signal }
      try {
        // Let all synchronous connection watchers retire the previous permission cache first.
        await nextTick()
        signal.throwIfAborted()
        await access.load({ force: true })
        signal.throwIfAborted()
        const result = await api().getCatalog({}, options)
        signal.throwIfAborted()
        catalog.value = result
        let receivedInstances = false
        let receivedHosts = !canManageHosts.value
        function ready() {
          if (!receivedHosts || !receivedInstances) return
          state.value.connected = true
          state.value.error = undefined
          attempt = 0
        }
        async function readInstances() {
          for await (const batch of api().watchInstances({}, options)) {
            if (controller.signal.aborted) return
            environments.value = instances.value = batch.instances
            receivedInstances = true
            ready()
          }
          throw new ConnectError('Stream closed', Code.Unavailable)
        }
        async function readHosts() {
          for await (const batch of api().watchHosts({}, options)) {
            if (controller.signal.aborted) return
            if (receivedHosts && batch.hosts.some(host => host.online && !hosts.value.some(prev => prev.id === host.id && prev.online))) {
              const next = await api().getCatalog({}, options)
              if (controller.signal.aborted) return
              catalog.value = next
            }
            hosts.value = batch.hosts
            receivedHosts = true
            ready()
          }
          throw new ConnectError('Stream closed', Code.Unavailable)
        }
        await Promise.all([readInstances(), canManageHosts.value && readHosts()])
      } catch (cause) {
        if (signal.aborted) return
        stop()
        state.value.connected = undefined
        state.value.error = message(cause)
        if (!retryable(cause)) environments.value = undefined
        instances.value = []
        hosts.value = []
        users.value = []
        groups.value = []
        if (!retryable(cause)) return
        await wait(signal, CLOUD_RETRY_MS * 2 ** Math.min(attempt++, 4))
      } finally {
        stop()
        signal.removeEventListener('abort', stop)
      }
    }
  }

  async function targets(kind: AccessTargetKind, signal: AbortSignal) {
    const rows: AccessTarget[] = []
    let pageToken = ''
    do {
      signal.throwIfAborted()
      const page = await api().listAccessTargets({ kind, pageSize: CLOUD_PAGE_SIZE, pageToken }, { signal })
      rows.push(...page.targets)
      pageToken = page.nextPageToken
    } while (pageToken)
    return rows
  }

  async function result(operationId: string, signal: AbortSignal) {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted()
      try {
        for await (const event of api().watchOperation({ operationId }, { signal })) {
          signal.throwIfAborted()
          if (event.state === OperationState.SUCCEEDED) return event
          if (event.state === OperationState.FAILED) throw new ConnectError(event.failure?.code ?? 'Failed', Code.FailedPrecondition)
        }
        throw new ConnectError('Stream closed', Code.Unavailable)
      } catch (cause) {
        if (signal.aborted || !retryable(cause) || attempt >= 4) throw cause
        await wait(signal, CLOUD_RETRY_MS * 2 ** attempt)
      }
    }
  }

  function dismiss(id: string) {
    operations.value = operations.value.filter(item => item.id !== id)
  }

  async function track(item: Operation, signal: AbortSignal) {
    try {
      const event = await result(item.id, signal)
      signal.throwIfAborted()
      if (item.instanceId || item.local) {
        dismiss(item.id)
        return
      }
      const prepared = event.preparedHost
      if (!prepared?.hardware || !prepared.defaultLimits || !prepared.registrationId || prepared.engineId !== item.engineId) {
        item.error = tt('Unavailable')
        return
      }
      item.prepared = prepared
    } catch (cause) {
      if (!signal.aborted) item.error = message(cause)
    }
  }

  async function submit(
    send: (signal: AbortSignal) => Promise<{ operationId: string, instanceId?: string }>,
    background?: Pick<Operation, 'name' | 'engineId' | 'local'>
  ) {
    const signal = active()
    if (state.value.busy) throw new ConnectError('Busy', Code.Aborted)
    state.value.busy = true
    try {
      const { operationId, instanceId } = await send(signal)
      signal.throwIfAborted()
      if (!background) return await result(operationId, signal)
      if (operations.value.some(item => item.id === operationId)) return
      operations.value.push({ ...background, id: operationId, instanceId })
      void track(operations.value.at(-1)!, signal)
    } finally {
      if (!signal.aborted) state.value.busy = undefined
    }
  }

  async function observe(instanceId: string, signal: AbortSignal) {
    while (!signal.aborted) {
      try {
        for await (const batch of api().watchInstanceMetrics({ instanceId }, { signal })) {
          if (signal.aborted) return
          const rows = batch.snapshot ? batch.samples : [...samples.value, ...batch.samples]
          const end = Date.parse(rows.at(-1)?.measuredAt ?? '')
          samples.value = rows.filter(sample => Date.parse(sample.measuredAt) >= end - CLOUD_HISTORY_MS)
          state.value.metricsError = undefined
        }
        throw new ConnectError('Stream closed', Code.Unavailable)
      } catch (cause) {
        if (signal.aborted) return
        state.value.metricsError = message(cause)
        if (!retryable(cause)) {
          samples.value = []
          return
        }
        await wait(signal, CLOUD_RETRY_MS)
      }
    }
  }

  async function preview(signal: AbortSignal) {
    try {
      for await (const batch of api().watchInstances({}, { signal })) {
        if (!signal.aborted) environments.value = batch.instances
        return
      }
    } catch (cause) {
      // The menu opens its own live stream and reports failures there.
      if (!signal.aborted && !retryable(cause)) environments.value = undefined
    }
  }

  const methods = {
    preloadEnvironments() {
      preload?.abort()
      if (scope || !session.transport) return () => {}
      const controller = preload = new AbortController()
      void preview(controller.signal).finally(() => controller.abort())
      return () => controller.abort()
    },
    message,
    engineName: (id: string) => catalog.value?.engines.find(item => item.id === id)?.name ?? id,
    imageName: (id: string) => catalog.value?.images.find(item => item.id === id)?.name ?? id,
    start() {
      if (++readers === 1) methods.retry()
      return () => {
        if (--readers === 0) reset()
      }
    },
    retry() {
      reset()
      if (!readers) return
      if (!session.transport) {
        state.value.error = tt('Not connected')
        return
      }
      preload?.abort()
      scope = new AbortController()
      void follow(scope.signal)
      for (const item of operations.value) {
        if (!item.prepared && !item.error) void track(item, scope.signal)
      }
    },
    watchMetrics(instanceId: string) {
      metrics?.abort()
      samples.value = []
      state.value.metricsError = undefined
      const controller = metrics = new AbortController()
      void observe(instanceId, controller.signal)
      return () => {
        controller.abort()
        if (metrics === controller) {
          metrics = undefined
          samples.value = []
          state.value.metricsError = undefined
        }
      }
    },
    async loadTargets() {
      if (directory) return directory
      const signal = active()
      directory = (async () => {
        const [people, teams] = await Promise.all([targets(AccessTargetKind.USER, signal), targets(AccessTargetKind.GROUP, signal)])
        signal.throwIfAborted()
        users.value = people
        groups.value = teams
      })()
      try {
        await directory
      } finally {
        if (!signal.aborted) directory = undefined
      }
    },
    async limits(request: MessageInitShape<typeof GetInstanceLimitsRequestSchema>) {
      const signal = active()
      const result = await api().getInstanceLimits(request, { signal })
      signal.throwIfAborted()
      return result
    },
    create: (request: MessageInitShape<typeof CreateInstanceRequestSchema>) => submit(signal => api().createInstance(request, { signal }), { name: request.name ?? '' }),
    update: (request: MessageInitShape<typeof UpdateInstanceRequestSchema>) => submit(signal => api().updateInstance(request, { signal })),
    remove: (request: MessageInitShape<typeof DeleteInstanceRequestSchema>) => submit(signal => api().deleteInstance(request, { signal })),
    async inspectHostKey(request: MessageInitShape<typeof InspectHostKeyRequestSchema>) {
      const signal = active()
      const result = await api().inspectHostKey(request, { signal })
      signal.throwIfAborted()
      return result
    },
    removeHost: (request: MessageInitShape<typeof RemoveHostRequestSchema>) => submit(signal => api().removeHost(request, { signal })),
    prepareHost: (request: MessageInitShape<typeof PrepareHostRequestSchema>, name: string) => submit(
      signal => api().prepareHost(request, { signal }),
      { name, engineId: request.engineId, local: request.localRevision !== undefined }
    ),
    async addHost(request: MessageInitShape<typeof AddHostRequestSchema>) {
      await submit(signal => api().addHost(request, { signal }))
      operations.value = operations.value.filter(item => !item.prepared || item.prepared.registrationId !== request.registrationId)
    },
    async planDisableHost(request: MessageInitShape<typeof PlanDisableHostRequestSchema>) {
      const signal = active()
      const result = await api().planDisableHost(request, { signal })
      signal.throwIfAborted()
      return result
    },
    async planReinstall(request: MessageInitShape<typeof PlanReinstallRequestSchema>) {
      const signal = active()
      const result = await api().planReinstall(request, { signal })
      signal.throwIfAborted()
      return result
    },
    confirmPlan: (request: MessageInitShape<typeof ConfirmPlanRequestSchema>) => submit(signal => api().confirmPlan(request, { signal })),
    updateHost: (request: MessageInitShape<typeof UpdateHostRequestSchema>) => submit(signal => api().updateHost(request, { signal }))
  }

  watch(() => session.connectionVersion, () => {
    preload?.abort()
    environments.value = undefined
    operations.value = []
    methods.retry()
  }, { flush: 'sync' })

  return {
    environments, operations, dismiss, catalog, instances, hosts, users, groups, samples, canManageHosts, canCreate,
    connected: computed(() => !!state.value.connected),
    busy: computed(() => !!state.value.busy),
    error: computed(() => state.value.error),
    metricsError: computed(() => state.value.metricsError),
    ...methods
  }
})
