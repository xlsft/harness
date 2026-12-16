import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiKeys from './Keys.vue'

const meta = {
  title: 'Navigation/Keys',
  component: UiKeys,
  args: { keys: 'meta+enter' }
} satisfies Meta<typeof UiKeys>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Keys appearance. */
export const Default: Story = {}

/** Preview the multiple variant. */
export const Multiple: Story = { args: { keys: 'arrowup arrowdown' } }
