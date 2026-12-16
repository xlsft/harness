import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiSelect from './Select.vue'

const meta = {
  title: 'Form/Select',
  component: UiSelect,
  args: { ariaLabel: 'Language',
    options: [
      { value: 'en', label: 'English' },
      { value: 'fr', label: 'French' }
    ] },
  render: args => ({
    components: { UiSelect },
    setup: () => ({ args }),
    template: '<div class="w-60"><UiSelect v-bind="args" /></div>'
  })
} satisfies Meta<typeof UiSelect>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Select appearance. */
export const Default: Story = {}

/** Preview the disabled variant. */
export const Disabled: Story = { args: { disabled: true } }

/** Preview the filter variant. */
export const Filter: Story = { args: { options: Array.from({ length: 12 }, (_, index) => ({
  value: String(index),
  label: `Option ${index + 1}`,
  group: index < 6 ? 'Pinned' : 'More'
})) } }

/** Search by a synonym without adding it to the option label. */
export const Keywords: Story = {
  args: { options: [
    { value: 'en', label: 'English', keywords: 'anglais' },
    { value: 'fr', label: 'French', keywords: 'français' }
  ] }
}
