// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import FileHeader from '~/components/diff/FileHeader.vue'
import type { DiffGroup } from '~/lib/files/diff'

afterEach(() => vi.unstubAllGlobals())

const group: DiffGroup = {
  path: '/repo/name', label: 'name', kind: 'R', oldPath: '/repo/original', hunks: [],
  stats: { add: 1, del: 0 }, binary: false, tooLarge: false
}

function mountHeader() {
  const openPane = vi.fn()
  const writeText = vi.fn()
  const path = ref('')
  const attachments = ref<string[]>([])
  vi.stubGlobal('useState', (key: string) => key === 'files-open-path' ? path : attachments)
  vi.stubGlobal('usePanes', () => ({ openPane }))
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  vi.stubGlobal('tt', (text: string) => text)
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  const wrapper = mount(FileHeader, {
    props: {
      group, cwd: '/repo', viewed: false, collapsed: true,
      hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: ['+one'] }]
    },
    global: {
      mocks: { tt: (text: string) => text },
      stubs: {
        UiIcon: true,
        UiMenu: { template: '<div><slot /></div>' },
        UiMenuItem: { template: '<button><slot /></button>' },
        UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' }
      }
    }
  })
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  return { wrapper, click, openPane, path, attachments, writeText }
}

it('keeps file commands independent from the disclosure button', async () => {
  const { wrapper, click, openPane, path, attachments } = mountHeader()
  await click('Mark as viewed')
  expect(wrapper.emitted('viewed')).toHaveLength(1)
  await click('Attach as context')
  expect(attachments.value).toEqual(['name'])
  await click('Open file')
  expect(path.value).toBe(group.path)
  expect(openPane).toHaveBeenCalledWith('files')
  expect(wrapper.emitted('toggle')).toBeUndefined()
  const toggle = wrapper.get('button[aria-expanded="false"]')
  expect(toggle.attributes('title')).toBe('/repo/original → /repo/name')
  await toggle.trigger('click')
  expect(wrapper.emitted('toggle')).toHaveLength(1)
  wrapper.unmount()
})

it('copies the selected paths and all loaded changes, including lazy hunks', async () => {
  const { wrapper, click, writeText } = mountHeader()
  await click('Relative path')
  await click('Absolute path')
  await click('Diff')
  expect(writeText.mock.calls).toEqual([['name'], ['/repo/name'], [expect.stringContaining('+one')]])
  wrapper.unmount()
})
