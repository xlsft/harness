import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiMenuItem from './MenuItem.vue'

const meta = {
  title: 'Overlay/MenuItem',
  component: UiMenuItem,
  render: args => ({
    components: { UiMenuItem },
    setup: () => ({ args }),
    template: '<div role="menu" class="w-64"><UiMenuItem v-bind="args">Show details</UiMenuItem></div>'
  })
} satisfies Meta<typeof UiMenuItem>

export default meta
type Story = StoryObj<typeof meta>

/** An action with a shortcut. */
export const Shortcut: Story = { args: { kbd: 'meta+j' } }
/** A persistent selection. */
export const Checked: Story = { args: { role: 'menuitemcheckbox', checked: true } }
/** An unavailable action. */
export const Disabled: Story = { args: { disabled: true } }

/** Place a long explanation below an action in narrow menus. */
export const Description: Story = {
  args: { icon: 'monitor', description: 'Inspect the details of the current workspace and its devices.' }
}
