// @vitest-environment happy-dom
import { ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { useTabMenu } from '~/composables/navigation/useTabMenu'
import { resolveContext } from '~/lib/context'

it('pins tabs first and confirms bulk closes without including pinned or newly opened tabs', async () => {
  const source = ref(['a', 'b', 'c'].map(value => ({ value, label: value })))
  const close = vi.fn()
  const duplicate = vi.fn()
  const menu = useTabMenu(source, close, duplicate)
  function items(index: number) {
    const event = new MouseEvent('contextmenu')
    menu.context(source.value[index]!, event)
    return resolveContext(event)!
  }
  items(2).find(item => item.label === 'Pin')!.run!()
  expect(menu.tabs.value.map(tab => tab.value)).toEqual(['c', 'a', 'b'])
  items(0).find(item => item.label === 'Duplicate tab')!.run!()
  expect(duplicate).toHaveBeenCalledWith(source.value[0])
  const action = items(0).find(item => item.label === 'Close other tabs')!
  source.value.push({ value: 'd', label: 'd' })
  expect(close).not.toHaveBeenCalled()
  await action.children![0]!.run!()
  expect(close).toHaveBeenCalledExactlyOnceWith('b')
})
