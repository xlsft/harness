// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Computer from '~/components/transcript/request/Computer.vue'
import TranscriptRequestDevice from '~/components/transcript/request/Device.vue'
import Skill from '~/components/transcript/request/Skill.vue'
import type { ComputerAccessItem, DemoSkillReviewItem } from '~/lib/session/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'
import UiCard from '~~/modules/ui/components/layout/card/Card.vue'

afterEach(() => vi.unstubAllGlobals())

function setup(device: object, remote = false) {
  for (const [name, value] of Object.entries({ computed, ref, tt })) vi.stubGlobal(name, value)
  vi.stubGlobal('useSessionStore', () => ({ sessions: { s: { meta: { remote } } } }))
  vi.stubGlobal('useDeviceStore', () => device)
  return {
    components: { TranscriptRequestDevice, UiCard, UiButton, UiNotice, UiInput, UiTextarea },
    stubs: { UiIcon: true, UiSelect: true },
    mocks: { tt }
  }
}

it('submits selected apps once and allows a denial after an error', async () => {
  const item: ComputerAccessItem = {
    kind: 'computerAccess', state: 'pending', id: 'a', toolUseId: 't', profileName: '', reason: '', approved: [], missing: [],
    apps: ['notes', 'calendar'].map(id => ({ id, name: id, tier: 'read', note: '' }))
  }
  const respondToComputerAccess = vi.fn().mockRejectedValueOnce(new Error('[unavailable] Retry'))
  const card = mount(Computer, { props: { item, sessionId: 's' }, global: setup({ respondToComputerAccess }) })
  await card.get('input').setValue(false)
  const [allow, deny] = card.findAll('button')
  allow!.element.click()
  deny!.element.click()
  await flushPromises()
  expect(respondToComputerAccess).toHaveBeenCalledExactlyOnceWith('s', 'a', ['calendar'])
  expect(card.get('[role="alert"]').text()).toBe('Retry')
  await deny!.trigger('click')
  expect(respondToComputerAccess).toHaveBeenLastCalledWith('s', 'a', [])
  expect(card.find('[role="alert"]').exists()).toBe(false)
  await card.setProps({ item: { ...item, state: 'resolved' } })
  expect(card.find('button').exists()).toBe(false)
  expect(card.text()).toContain('denied')
  card.unmount()
})

it('keeps skill drafts local and prevents remote approval', async () => {
  const item: DemoSkillReviewItem = {
    kind: 'demoSkillReview', state: 'pending', id: 'r', toolUseId: 't', recordingId: 'rec', name: 'demo',
    content: 'initial', scope: 'project', paths: { project: '', personal: '/skills/demo' }
  }
  const respondToDemoSkillReview = vi.fn()
  const props = { item, sessionId: 's' }
  const remote = mount(Skill, { props, global: setup({ respondToDemoSkillReview }, true) })
  expect(remote.find('button').exists()).toBe(false)
  expect(remote.get('textarea').element.disabled).toBe(true)
  remote.unmount()
  const local = mount(Skill, { props, global: setup({ respondToDemoSkillReview }) })
  await local.get('textarea').setValue('edited')
  await local.get('input').setValue('note')
  await local.get('button').trigger('click')
  expect(item.content).toBe('initial')
  expect(respondToDemoSkillReview).toHaveBeenCalledExactlyOnceWith('s', 'r', { save: true, content: 'edited', note: 'note', scope: 'personal' })
  local.unmount()
})
