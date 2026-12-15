import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiIcon from './Icon.vue'

const meta = {
  title: 'Element/Icon',
  component: UiIcon,
  args: { name: 'agent', size: 24 }
} satisfies Meta<typeof UiIcon>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Icon appearance. */
export const Default: Story = {}

/** Preview the spin variant. */
export const Spin: Story = { args: { name: 'agent', spin: true } }
