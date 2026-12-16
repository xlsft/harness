import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiMonogram from './Monogram.vue'

const meta = {
  title: 'Brand/Monogram',
  component: UiMonogram,
  args: { text: 'openai' }
} satisfies Meta<typeof UiMonogram>

export default meta
type Story = StoryObj<typeof meta>

/** Tint single-color logos with the current theme. */
export const Monochrome: Story = {}

/** Retain a multicolor logo while dimming an inactive entry. */
export const Inactive: Story = { args: { text: 'claude', dim: true } }

/** Use an icon when the caller has no bundled logo. */
export const Schedule: Story = { args: { text: undefined, icon: 'clock' } }

/** Keep a short text fallback for uncatalogued names. */
export const Initials: Story = { args: { text: 'TS' } }
