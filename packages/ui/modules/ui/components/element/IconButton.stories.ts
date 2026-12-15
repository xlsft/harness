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

/** Header action with a high-contrast resting state. */
export const Header: Story = { args: { icon: 'settings', label: 'Settings', size: 30, white: true, kbd: '' } }

/** Compact transcript action. */
export const Compact: Story = { args: { icon: 'clipboard', label: 'Copy', size: 24, iconSize: 13, kbd: '' } }

/** A separate explanation can accompany a disabled action. */
export const Disabled: Story = { args: { disabled: true, tooltip: 'Enter text to search' } }

/** A pending primary action. */
export const Pending: Story = { args: { variant: 'primary', icon: 'loading', label: 'Sending', spin: true, kbd: '' } }

/** A bordered secondary action. */
export const Outline: Story = { args: { variant: 'outline', icon: 'check', label: 'Insert', kbd: '' } }
