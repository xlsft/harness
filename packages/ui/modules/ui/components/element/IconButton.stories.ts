import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiIconButton from './IconButton.vue'

const meta = {
  title: 'Element/IconButton',
  component: UiIconButton,
  args: { icon: 'search', label: 'Search', kbd: 'meta+k' }
} satisfies Meta<typeof UiIconButton>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default IconButton appearance. */
export const Default: Story = {}

/** Preview the active variant. */
export const Active: Story = { args: { active: true } }

/** Preview the pressed variant. */
export const Pressed: Story = { args: { pressed: true } }
