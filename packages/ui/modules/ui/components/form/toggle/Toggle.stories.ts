import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiToggle from './Toggle.vue'

const meta = {
  title: 'Form/Toggle',
  component: UiToggle,
  args: { label: 'Notifications' }
} satisfies Meta<typeof UiToggle>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Toggle appearance. */
export const Default: Story = {}

/** Preview the disabled variant. */
export const Disabled: Story = { args: { disabled: true } }
