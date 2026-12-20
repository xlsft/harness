import { createPinia, setActivePinia } from 'pinia'
import { expect, it } from 'vitest'
import { useDeviceStore } from '~/stores/device.store'
import { useSessionStore } from '~/stores/session.store'
import { MockTransport } from '~~/test/fixtures/transport'

it('reports disconnected approvals and unsupported skill reviews', async () => {
  setActivePinia(createPinia())
  const device = useDeviceStore()
  await expect(device.respondToComputerAccess('s', 'r', [])).rejects.toThrow('Not connected')
  const client = new MockTransport()
  Object.defineProperty(client, 'respondToDemoSkillReview', { value: undefined })
  useSessionStore().transport = client
  await expect(device.respondToDemoSkillReview('s', 'r', {
    save: false, content: '', note: '', scope: 'personal'
  })).rejects.toThrow('cannot review')
})
