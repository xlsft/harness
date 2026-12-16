import { reactive } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useSessionNavigation } from '~/composables/session/useSessionNavigation'

afterEach(() => vi.unstubAllGlobals())

it('delegates routing to the mounted transcript and leaves secondary routes on selection', () => {
  const route = reactive({ path: '/', query: { pane: 'files' } })
  const open = vi.fn()
  const navigate = vi.fn()
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useSessionStore', () => ({ open }))
  vi.stubGlobal('navigateTo', navigate)
  const navigation = useSessionNavigation()
  navigation.openSession('first')
  expect(open).toHaveBeenCalledWith('first')
  expect(navigate).not.toHaveBeenCalled()
  route.path = '/inbox'
  expect(navigation.inTranscript.value).toBe(false)
  navigation.openSession('second')
  expect(open).toHaveBeenLastCalledWith('second')
  expect(navigate).toHaveBeenCalledWith({ path: '/' })
})
