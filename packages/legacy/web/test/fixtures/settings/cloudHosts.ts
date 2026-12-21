import { create } from '@bufbuild/protobuf'
import { reactive } from 'vue'
import { vi } from 'vitest'
import {
  type PreparedHost, type PrepareHostRequest, GetCatalogResponseSchema, HostSchema, InspectHostKeyResponseSchema, OperationState,
  PlanDisableHostResponseSchema, WatchOperationResponseSchema
} from '~/gen/harness/cloud/v1/cloud_pb'

/** @returns Host registration and evacuation snapshots for the Cloud settings dialog. */
export function createHostSettings() {
  const operations = reactive<{ id: string, name: string, local: boolean, prepared?: PreparedHost }[]>([])
  return {
    operations,
    hosts: [create(HostSchema, {
      id: 'local', name: 'Atlas', thisServer: true, engineId: 'gvisor', revision: 'rev1', online: true,
      hardware: { vcpu: 16, ramGib: 32, diskGib: 500 },
      limits: { vcpu: 16, ramGib: 32, diskGib: 450 },
      allocated: { vcpu: 4, ramGib: 8, diskGib: 64 }
    })],
    catalog: create(GetCatalogResponseSchema, { engines: [{ id: 'gvisor', name: 'gVisor', available: true }] }),
    engineName: () => 'gVisor',
    message: () => 'Offline',
    inspectHostKey: vi.fn().mockResolvedValue(create(InspectHostKeyResponseSchema, {
      inspectionId: 'inspection', algorithm: 'ssh-ed25519', fingerprintSha256: 'SHA256:sample'
    })),
    prepareHost: vi.fn(async (request: PrepareHostRequest, name: string) => {
      const local = request.localRevision !== undefined
      const event = create(WatchOperationResponseSchema, {
        state: OperationState.SUCCEEDED,
        preparedHost: {
          registrationId: 'registration', address: 'edge.example', engineId: 'gvisor',
          hardware: { vcpu: 16, ramGib: 32, diskGib: 300 },
          defaultLimits: { vcpu: 14, ramGib: 28, diskGib: 255 }
        }
      })
      operations.push({ id: 'setup', name, local, prepared: local ? undefined : event.preparedHost })
    }),
    removeHost: vi.fn().mockResolvedValue(create(WatchOperationResponseSchema, { state: OperationState.SUCCEEDED })),
    addHost: vi.fn().mockResolvedValue(create(WatchOperationResponseSchema, { state: OperationState.SUCCEEDED })),
    updateHost: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined),
    planDisableHost: vi.fn()
      .mockResolvedValueOnce(create(PlanDisableHostResponseSchema, { moves: [{ instanceId: 'api', instanceName: 'API' }] }))
      .mockResolvedValue(create(PlanDisableHostResponseSchema, {
        plan: { id: 'reviewed' },
        moves: [{ instanceId: 'api', instanceName: 'API', destinationHostId: 'edge', destinationHostName: 'Edge' }]
      })),
    confirmPlan: vi.fn().mockResolvedValue(create(WatchOperationResponseSchema, { state: OperationState.SUCCEEDED }))
  }
}
