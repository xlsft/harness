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

it('isolates app choices and pending replies across requests', async () => {
  const item: ComputerAccessItem = {
    kind: 'computerAccess', state: 'pending', id: 'first', toolUseId: 't', profileName: '', reason: '', approved: [], missing: [],
    apps: [{ id: 'notes', name: 'Notes', tier: 'read', note: '' }]
  }
  const pending = Promise.withResolvers<undefined>()
  const respondToComputerAccess = vi.fn().mockReturnValueOnce(pending.promise)
  const card = mount(Computer, { props: { item, sessionId: 's' }, global: setup({ respondToComputerAccess }) })
  await card.get('button').trigger('click')
  expect(card.get('input').element.disabled).toBe(true)
  await card.setProps({ item: { ...item, id: 'second', apps: [{ ...item.apps[0]!, id: 'calendar', name: 'Calendar' }] } })
  expect(card.get('input').element.checked).toBe(true)
  expect(card.get('button').element.disabled).toBe(false)
  pending.reject(new Error('Old request'))
  await flushPromises()
  expect(card.find('[role="alert"]').exists()).toBe(false)
  await card.get('button').trigger('click')
  expect(respondToComputerAccess).toHaveBeenLastCalledWith('s', 'second', ['calendar'])
  card.unmount()
})

it('keeps remote app choices read-only', () => {
  const item: ComputerAccessItem = {
    kind: 'computerAccess', state: 'pending', id: 'first', toolUseId: 't', profileName: '', reason: '', approved: [], missing: [],
    apps: [{ id: 'notes', name: 'Notes', tier: 'read', note: '' }]
  }
  const card = mount(Computer, { props: { item, sessionId: 's' }, global: setup({}, true) })
  expect(card.get('input').element.disabled).toBe(true)
  expect(card.find('button').exists()).toBe(false)
  card.unmount()
})

it('keeps edits on replay but starts a clean review for another session with the same request id', async () => {
  const item: DemoSkillReviewItem = {
    kind: 'demoSkillReview', state: 'pending', id: 'r', toolUseId: 't', recordingId: 'rec', name: 'demo',
    content: 'initial', scope: 'project', paths: { project: '/project', personal: '/personal' }
  }
  const card = mount(Skill, { props: { item, sessionId: 's' }, global: setup({}) })
  await card.get('textarea').setValue('edited')
  await card.get('input').setValue('private note')
  await card.setProps({ item: { ...item } })
  expect(card.get('textarea').element.value).toBe('edited')
  await card.setProps({ item: { ...item, content: 'new' }, sessionId: 'other' })
  expect(card.get('textarea').element.value).toBe('new')
  expect(card.get('input').element.value).toBe('')
  card.unmount()
})

it('waits for local session details before enabling device decisions', async () => {
  const item: ComputerAccessItem = {
    kind: 'computerAccess', state: 'pending', id: 'a', toolUseId: 't', profileName: '', reason: '', approved: [], missing: [],
    apps: [{ id: 'notes', name: 'Notes', tier: 'read', note: '' }]
  }
  const respondToComputerAccess = vi.fn()
  const global = setup({ respondToComputerAccess })
  const remote = ref<boolean>()
  vi.stubGlobal('useSessionStore', () => ({ sessions: { s: { meta: { get remote() { return remote.value } } } } }))
  const card = mount(Computer, { props: { item, sessionId: 's' }, global })
  expect(card.find('button').exists()).toBe(false)
  expect(card.get('input').element.disabled).toBe(true)
  remote.value = false
  await flushPromises()
  await card.get('button').trigger('click')
  expect(respondToComputerAccess).toHaveBeenCalledOnce()
  card.unmount()
})
