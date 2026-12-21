import { create, type MessageInitShape } from '@bufbuild/protobuf'
import { ref } from 'vue'
import { vi } from 'vitest'
import {
  AccessTargetSchema,
  type ConfirmPlanRequestSchema,
  type PlanReinstallRequestSchema,
  PlanReinstallResponseSchema,
  type WatchOperationResponse,
  WatchOperationResponseSchema,
  type CreateInstanceRequestSchema,
  type DeleteInstanceRequestSchema,
  GetCatalogResponseSchema,
  type GetInstanceLimitsRequestSchema,
  type GetInstanceLimitsResponse,
  GetInstanceLimitsResponseSchema,
  InstanceSchema,
  InstanceState,
  type UpdateInstanceRequestSchema,
  UsageSchema
} from '~/gen/harness/cloud/v1/cloud_pb'

/** @returns A fresh directory whose display names differ from its access IDs. */
export function createDirectory() {
  return Array.from({ length: 100 }, (_, index) => create(AccessTargetSchema, { id: 'user-' + index, name: 'User ' + index }))
}

/** @returns A reactive Cloud store fixture with independent snapshots and mutation spies. */
export function createInstanceStore() {
  const catalog = create(GetCatalogResponseSchema, {
    engines: [{ id: 'gvisor', name: 'gVisor', available: true }],
    images: [
      { id: 'ubuntu-26.04', name: 'Ubuntu 26.04', unavailableReason: 'Not installed' },
      { id: 'debian-12', name: 'Debian 12', available: true },
      { id: 'debian-13', name: 'Debian 13', available: true }
    ],
    software: ['Docker', 'Python', 'Rust'].map(name => ({
      id: name.toLowerCase(), name, available: true, imageIds: ['debian-12', 'debian-13']
    }))
  })
  const instance = create(InstanceSchema, {
    id: 'instance-1',
    revision: 'rev-1',
    name: 'demo-web',
    engineId: 'gvisor',
    allowInternet: true,
    hostName: 'Atlas',
    hostId: 'host-1',
    imageId: 'debian-12',
    installedSoftwareIds: ['docker', 'python'],
    limits: { vcpu: 2, ramGib: 4, diskGib: 32 },
    access: { userIds: ['u-1'], groupIds: ['g-1'] },
    canUse: true,
    canEdit: true,
    canDelete: true,
    state: InstanceState.RUNNING
  })
  const stop = vi.fn()
  const fixture = {
    operations: [],
    instances: [instance],
    catalog,
    users: [create(AccessTargetSchema, { id: 'u-1', name: 'alex' })],
    groups: [create(AccessTargetSchema, { id: 'g-1', name: 'Backend' })],
    samples: [65, 60, 5, 0].map(seconds => create(UsageSchema, {
      measuredAt: new Date(Date.now() - seconds * 1000).toISOString(),
      cpuCores: seconds / 100 + 0.25, ramBytes: 1024n ** 3n, diskBytes: 8n * 1024n ** 3n
    })),
    connected: true,
    canCreate: true,
    busy: false,
    limits: vi.fn(async (request: MessageInitShape<typeof GetInstanceLimitsRequestSchema>) => create(GetInstanceLimitsResponseSchema, {
      minimum: { vcpu: 1, ramGib: 1, diskGib: request.instanceId ? 32 : 1 },
      maximum: { vcpu: 12, ramGib: 24, diskGib: 386 },
      suggested: { vcpu: 2, ramGib: 4, diskGib: 32 },
      fits: true
    })),
    create: vi.fn<(request: MessageInitShape<typeof CreateInstanceRequestSchema>) => Promise<void>>().mockResolvedValue(undefined),
    update: vi.fn<(request: MessageInitShape<typeof UpdateInstanceRequestSchema>) => Promise<void>>().mockResolvedValue(undefined),
    planReinstall: vi.fn(async (request: MessageInitShape<typeof PlanReinstallRequestSchema>) => create(PlanReinstallResponseSchema, {
      plan: { id: 'plan-1', expiresAt: new Date(Date.now() + 60_000).toISOString() },
      instanceName: instance.name, currentImageId: instance.imageId, targetImageId: request.imageId,
      softwareIds: [...instance.installedSoftwareIds, ...(request.changes?.addSoftwareIds ?? [])]
    })),
    confirmPlan: vi.fn<(request: MessageInitShape<typeof ConfirmPlanRequestSchema>) => Promise<WatchOperationResponse>>().mockResolvedValue(create(WatchOperationResponseSchema)),
    remove: vi.fn<(request: MessageInitShape<typeof DeleteInstanceRequestSchema>) => Promise<void>>().mockResolvedValue(undefined),
    loadTargets: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    watchMetrics: vi.fn<(id: string) => () => void>().mockReturnValue(stop),
    stop,
    engineName: (id: string) => catalog.engines.find(item => item.id === id)?.name ?? id,
    imageName: (id: string) => catalog.images.find(item => item.id === id)?.name ?? id,
    message: (error: Error) => error.message
  }
  return ref<typeof fixture>(fixture).value
}

/** @returns Controls for delaying a limits response past a later successful check. */
export function deferLimits() {
  const pending = Promise.withResolvers<GetInstanceLimitsResponse>()
  return {
    response: pending.promise,
    rejectPlacement: () => pending.resolve(create(GetInstanceLimitsResponseSchema, { fits: false }))
  }
}
