import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiAvatar from './Avatar.vue'

const meta = {
  title: 'Element/Avatar',
  component: UiAvatar,
  args: { name: 'Alex', size: 36 }
} satisfies Meta<typeof UiAvatar>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Avatar appearance. */
export const Default: Story = {}

/** Preview the fallback variant. */
export const Fallback: Story = { args: { src: 'data:image/png;base64,AA==' } }

/** Preview the seed variant. */
export const Seed: Story = { args: { name: '', seed: 'Jay' } }
