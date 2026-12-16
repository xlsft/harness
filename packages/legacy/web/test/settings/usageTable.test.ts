// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import UsageTable from '~/components/settings/account/UsageTable.vue'
import { MockUsageApi } from '~~/test/fixtures/settings/usage'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

it('shares totals columns and restricts scope changes to user rows', async () => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('tt', tt)
  const { report, users } = await new MockUsageApi(true).getUsage()
  const wrapper = mount(UsageTable, { props: { rows: report.models, colour: () => 'red' }, global: { mocks: { tt } } })
  const headings = () => wrapper.findAll('th').map(cell => cell.text())
  expect(headings()).toEqual(['Model', 'Requests', 'Tokens', 'Cost'])
  expect(wrapper.get('tbody span span').attributes('style')).toContain('red')
  expect(wrapper.text()).toContain('tokens only')
  await wrapper.get('tbody tr').trigger('click')
  expect(wrapper.emitted('select')).toBeUndefined()

  await wrapper.setProps({ rows: users })
  expect(headings()).toEqual(['User', 'Requests', 'Tokens', 'Cost', 'Last active'])
  expect(wrapper.get('tbody tr').findAll('td')[3]!.text()).toMatch(/\+$/)
  await wrapper.get('tbody tr').trigger('click')
  expect(wrapper.emitted('select')).toEqual([[users[0]!.userId]])
  wrapper.unmount()
})
