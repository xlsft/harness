import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiMark from './Mark.vue'

const meta = {
  title: 'Element/Mark',
  component: UiMark,
  args: { width: 72 }
} satisfies Meta<typeof UiMark>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Mark appearance. */
export const Default: Story = {}

/** Preview the small variant. */
export const Small: Story = { args: { width: 32 } }
