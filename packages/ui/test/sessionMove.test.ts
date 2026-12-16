// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Move from '~/components/session/Move.vue'
import type { MoveCheck } from '~/lib/hosts/types'
import { tt } from '~~/modules/locales/runtime'

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const ready: MoveCheck = {
  ok: true, problems: [], hostName: 'One', repositoryKey: 'demo', branch: 'feature', base: 'main',
  commits: 2, uncommittedFiles: 0, permissionMode: 'default', permissionNote: '', working: false
}

async function setup() {
  connection.version = 1
  const target = ref('')
  const hosts = {
    list: vi.fn(async () => [{ id: 'one', name: 'One', online: true }, { id: 'two', name: 'Two', online: true }]),
    checkMove: vi.fn(async () => ready),
    move: vi.fn()
  }
  const add = vi.fn()
  for (const [key, value] of Object.entries({
    tt, watch, computed, ref, MODE_LABEL: { default: 'Default' }, useMoveSession: () => target,
    useHostsStore: () => hosts, useSessionStore: () => ({ sessions: {} }), useToast: () => ({ add })
  })) vi.stubGlobal(key, value)
  const wrapper = mount(Move, {
    global: {
      mocks: { tt },
      stubs: {
        UModal: { template: '<section><slot name="body" /><slot name="footer" /></section>' },
        UiSelect: { props: ['modelValue', 'options'], template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option>one</option><option>two</option></select>' },
        UiButton: { template: '<button><slot /></button>' }, UiLoader: true, UiToggle: true, UiTextarea: true
      }
    }
  })
  target.value = 'session'
  await flushPromises()
  return { hosts, target, wrapper, add, move: wrapper.findAll('button')[1]! }
}

it('checks the same preferred host again after closing and reopening the dialog', async () => {
  const { hosts, target, move } = await setup()
  target.value = ''
  await flushPromises()
  target.value = 'session'
  await flushPromises()
  expect(hosts.checkMove).toHaveBeenCalledTimes(2)
  expect(move.attributes('disabled')).toBeUndefined()
})

it('retires approval immediately and ignores an older check after another host is selected', async () => {
  const { hosts, wrapper, move } = await setup()
  const second = Promise.withResolvers<MoveCheck>()
  hosts.checkMove.mockReturnValueOnce(second.promise).mockResolvedValueOnce({ ...ready, ok: false })
  await wrapper.get('select').setValue('two')
  expect(move.attributes('disabled')).toBeDefined()
  await wrapper.get('select').setValue('one')
  await flushPromises()
  second.resolve(ready)
  await flushPromises()
  expect(move.attributes('disabled')).toBeDefined()
  expect(hosts.move).not.toHaveBeenCalled()
})

it('keeps a replacement dialog open when the previous session finishes moving', async () => {
  const { hosts, target, move, add } = await setup()
  const pending = Promise.withResolvers<{ hostName: string, branch: string }>()
  hosts.move.mockReturnValueOnce(pending.promise)
  await move.trigger('click')
  expect(hosts.move).toHaveBeenCalledExactlyOnceWith('session', 'one', { message: '', stopTurn: false, openPullRequest: false })
  target.value = 'other'
  await flushPromises()
  expect(move.attributes('disabled')).toBeDefined()
  pending.resolve({ hostName: 'One', branch: 'first' })
  await flushPromises()
  expect(target.value).toBe('other')
  expect(move.attributes('disabled')).toBeUndefined()
  expect(add).not.toHaveBeenCalled()
})

it('cannot submit a previous server check after reconnecting', async () => {
  const { hosts, move } = await setup()
  connection.version++
  await flushPromises()
  await move.trigger('click')
  expect(hosts.move).not.toHaveBeenCalled()
})
